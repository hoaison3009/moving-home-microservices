package vn.move;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** The order row is locked by the caller. Business state, journal and commands commit together. */
@Component
public class BookingSaga {

  final JdbcTemplate db;
  final Bus bus;

  public BookingSaga(JdbcTemplate db, Bus bus) {
    this.db = db;
    this.bus = bus;
  }

  public void open(MovingOrder order) {
    order.sagaId = UUID.randomUUID();
    db.update(
      "insert into saga_instances(id,order_id,phase) values(?,?,'WAIT_DEPOSIT')",
      order.sagaId,
      order.id
    );
    journal(order, "WAIT_DEPOSIT", 0, "Đã chốt giá, chờ tiền cọc");
  }

  void journal(MovingOrder order, String phase, int attempt, String detail) {
    db.update(
      "update saga_instances set phase=?,attempt=?,updated=now() where id=?",
      phase,
      attempt,
      order.sagaId
    );
    db.update(
      "insert into saga_steps(saga_id,step,attempt,detail,trace_id) values(?,?,?,?,?)",
      order.sagaId,
      phase,
      attempt,
      detail,
      Telemetry.id()
    );
    Telemetry.log(phase + " #" + attempt, order.id, order.sagaId);
  }

  static int backoff(int failedAttempt) {
    return switch (failedAttempt) {
      case 1 -> 2;
      case 2 -> 4;
      default -> 0;
    };
  }

  void command(MovingOrder o, String action, int attempt, int delay) {
    bus.emit(
      action.equals("refund") ? Bus.REFUNDS : Bus.DISPATCH,
      Map.of("sagaId", o.sagaId, "orderId", o.id, "action", action, "attempt", attempt),
      delay
    );
  }

  // Return the transition to apply, or null if only Saga state has changed.
  public String receive(MovingOrder o, JsonNode event) {
    String action = event.path("action").asText();
    if (
      !Set.of(
        "deposit",
        "held",
        "reserved",
        "temporary",
        "rejected",
        "released",
        "refunded",
        "review"
      ).contains(action)
    ) return action;
    if (
      o.sagaId == null || !event.path("sagaId").asText(o.sagaId.toString()).equals(o.sagaId.toString())
    ) {
      bus.emit(Bus.DEAD, Map.of("reason", "wrong saga", "event", event));
      return null;
    }
    var s = db.queryForMap("select * from saga_instances where id=? for update", o.sagaId);
    String phase = (String) s.get("phase");
    int attempt = (int) s.get("attempt");
    if (action.equals("deposit") && phase.equals("WAIT_DEPOSIT")) {
      journal(o, "WAIT_DISPATCH", 0, "Đã thu cọc, chờ điều phối viên chọn lịch");
      return "deposit";
    }
    if (action.equals("held") && phase.equals("WAIT_DISPATCH")) {
      db.update(
        "update saga_instances set mode=?,mover=? where id=?",
        event.path("mode").asText(),
        UUID.fromString(event.path("mover").asText()),
        o.sagaId
      );
      journal(o, "CONFIRMING", 1, "Đã giữ lịch, yêu cầu xác nhận lần 1");
      command(o, "confirm", 1, 0);
      return "hold";
    }
    if (phase.equals("CONFIRMING") && event.path("attempt").asInt() == attempt) {
      if (action.equals("reserved")) {
        o.mover = (UUID) s.get("mover");
        journal(o, "SUCCEEDED", attempt, "Đã xác nhận xe và người phụ trách");
        return "assign";
      }
      if (action.equals("temporary") || action.equals("rejected")) {
        int delay = action.equals("temporary") ? backoff(attempt) : 0;
        if (delay > 0) {
          journal(
            o,
            "CONFIRMING",
            attempt + 1,
            "Lỗi lần " + attempt + ", thử lại sau " + delay + " giây"
          );
          command(o, "confirm", attempt + 1, delay);
          return null;
        }
        journal(
          o,
          "RELEASING",
          attempt,
          action.equals("rejected")
            ? "Từ chối vĩnh viễn, yêu cầu nhả lịch"
            : "Hết lượt thử, yêu cầu nhả lịch"
        );
        command(o, "release", attempt, 0);
        return "compensate";
      }
    }
    if (action.equals("released") && phase.equals("RELEASING")) {
      journal(o, "REFUNDING", attempt, "Đã nhả lịch, yêu cầu hoàn tiền cọc");
      command(o, "refund", attempt, 0);
      return null;
    }
    if (action.equals("refunded") && phase.equals("REFUNDING")) {
      journal(o, "COMPENSATED", attempt, "Đã hoàn " + event.path("amount").asLong() + " đồng, hủy đơn");
      return "refunded";
    }
    if (action.equals("review") && !Set.of("COMPENSATED", "SUCCEEDED").contains(phase)) {
      journal(o, "MANUAL_REVIEW", attempt, "Cần đối soát: " + event.path("reason").asText());
      bus.emit(Bus.DEAD, Map.of("event", event, "reason", "manual review"));
    }
    return null; // duplicate or stale reply cannot move a terminal Saga backwards
  }
}

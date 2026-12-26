package vn.move;

import static vn.move.Support.*;

import jakarta.persistence.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

interface PaymentGateway {
  boolean charge(long amount, String scenario);
}

class MockProvider {

  int submit(long dong, boolean fail) {
    return fail ? 402 : 200;
  }
}

@Component
class MockAdapter implements PaymentGateway {

  private final MockProvider provider = new MockProvider();

  public boolean charge(long amount, String scenario) {
    return provider.submit(amount, "FAIL".equals(scenario)) == 200;
  }
}

record Pay(
  @NotNull UUID orderId,
  @NotNull @Pattern(regexp = "DEPOSIT|FINAL") String kind,
  @NotNull @Pattern(regexp = "OK|FAIL|TIMEOUT") String scenario
) {}

@RestController
@RequestMapping("/payments")
public class PaymentController {

  final JdbcTemplate db;
  final Bus bus;
  final PaymentGateway gateway;

  public PaymentController(JdbcTemplate db, Bus bus, PaymentGateway gateway) {
    this.db = db;
    this.bus = bus;
    this.gateway = gateway;
  }

  static long amount(long total, boolean deposit) {
    long first = (total * 30 + 50) / 100;
    return deposit ? first : total - first;
  }

  @PostMapping
  @Transactional(noRollbackFor = SimulatedTimeout.class)
  Map<String, Object> pay(@RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Pay p) {
    allow("CUSTOMER");
    check(key.length() >= 8 && key.length() <= 128, "Key cần từ 8 đến 128 ký tự");
    // Serialize repeated keys before reading the result, even after a state change.
    db.queryForList("select pg_advisory_xact_lock(hashtextextended(?,0))", actor() + key);
    var previous = db.queryForList(
      "select * from payments where customer=? and request_key=?",
      actor(),
      key
    );
    if (!previous.isEmpty()) {
      var row = previous.getFirst();
      check(
        row.get("order_id").equals(p.orderId()) &&
          row.get("kind").equals(p.kind()) &&
          row.get("scenario").equals(p.scenario()),
        "Key đã được dùng cho nội dung khác"
      );
      return row;
    }
    boolean deposit = p.kind().equals("DEPOSIT");
    db.queryForList("select pg_advisory_xact_lock(hashtextextended(?,1))", p.orderId() + p.kind());
    var o = order(p.orderId());
    check(
      o.customer().equals(actor()) && o.status().equals(deposit ? "CONFIRMED" : "DELIVERED"),
      "Chưa đến kỳ thu hoặc đã thu tiền"
    );
    check(
      db
        .queryForList(
          "select 1 from payments where order_id=? and kind=? and status='SUCCESS'",
          o.id(),
          p.kind()
        )
        .isEmpty(),
      "Đã thanh toán"
    );
    long value = amount(o.total(), deposit);
    Telemetry.log("charge " + p.kind(), o.id(), o.sagaId());
    boolean paid = gateway.charge(value, p.scenario());
    var row = db.queryForMap(
      "insert into payments(id,customer,order_id,kind,amount,status,request_key,scenario,saga_id) values(?,?,?,?,?,?,?,?,?) returning *",
      UUID.randomUUID(),
      actor(),
      o.id(),
      p.kind(),
      value,
      paid ? "SUCCESS" : "FAILED",
      key,
      p.scenario(),
      o.sagaId()
    );
    if (paid) bus.emit(
      Bus.ORDERS,
      Map.of(
        "orderId",
        o.id(),
        "sagaId",
        Objects.toString(o.sagaId(), ""),
        "action",
        deposit ? "deposit" : "final"
      )
    );
    if (p.scenario().equals("TIMEOUT")) throw new SimulatedTimeout();
    return row;
  }

  @GetMapping("/{id}")
  List<?> list(@PathVariable UUID id) {
    allow("CUSTOMER", "ADMIN");
    order(id);
    return db.queryForList(
      "select p.*,r.id refund_id,r.amount refund_amount,r.created refunded_at from payments p left join refunds r on r.payment_id=p.id where p.order_id=? order by p.created desc",
      id
    );
  }
}

class SimulatedTimeout extends ResponseStatusException {

  SimulatedTimeout() {
    super(HttpStatus.GATEWAY_TIMEOUT, "Mô phỏng mất phản hồi. Thử lại với cùng key.");
  }
}

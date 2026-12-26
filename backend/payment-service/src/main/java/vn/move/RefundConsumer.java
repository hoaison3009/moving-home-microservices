package vn.move;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.opentelemetry.api.trace.SpanKind;
import java.util.*;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class RefundConsumer {

  final JdbcTemplate db;
  final Bus bus;
  final ObjectMapper json;

  public RefundConsumer(JdbcTemplate db, Bus bus, ObjectMapper json) {
    this.db = db;
    this.bus = bus;
    this.json = json;
  }

  @RabbitListener(queues = Bus.REFUNDS)
  @Transactional(rollbackFor = Exception.class)
  public void refund(Message message) throws Exception {
    Telemetry.scoped(
      "consume moving.refunds",
      SpanKind.CONSUMER,
      message.getMessageProperties().getHeaders(),
      () -> {
        var e = json.readTree(message.getBody());
        UUID order = UUID.fromString(e.path("orderId").asText()),
          saga = UUID.fromString(e.path("sagaId").asText());
        if (
          db.update(
            "insert into refund_inbox values(?::uuid) on conflict do nothing",
            e.path("eventId").asText()
          ) == 0
        ) return;
        Telemetry.log("refund", order, saga);
        var paid = db.queryForList(
          "select * from payments where order_id=? and kind='DEPOSIT' and status='SUCCESS' for update",
          order
        );
        if (
          !e.path("action").asText().equals("refund") ||
          paid.isEmpty() ||
          (paid.getFirst().get("saga_id") != null && !saga.equals(paid.getFirst().get("saga_id"))) ||
          !db
            .queryForList(
              "select 1 from payments where order_id=? and kind='FINAL' and status='SUCCESS'",
              order
            )
            .isEmpty()
        ) {
          bus.emit(
            Bus.ORDERS,
            Map.of(
              "action",
              "review",
              "reason",
              "Không khớp khoản cọc",
              "orderId",
              order,
              "sagaId",
              saga
            )
          );
          return;
        }
        var p = paid.getFirst();
        // Simulated refund ledger. Never erase the original successful charge.
        db.update(
          "insert into refunds(id,payment_id,saga_id,order_id,amount) values(?,?,?,?,?) on conflict do nothing",
          UUID.randomUUID(),
          p.get("id"),
          saga,
          order,
          p.get("amount")
        );
        var refund = db.queryForMap(
          "select * from refunds where payment_id=? and saga_id=?",
          p.get("id"),
          saga
        );
        bus.emit(
          Bus.ORDERS,
          Map.of(
            "orderId",
            order,
            "sagaId",
            saga,
            "action",
            "refunded",
            "amount",
            refund.get("amount"),
            "refundId",
            refund.get("id")
          )
        );
      }
    );
  }
}

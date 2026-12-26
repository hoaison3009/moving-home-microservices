package vn.move;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.opentelemetry.api.trace.SpanKind;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.springframework.amqp.core.*;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class Bus {

  public static final String ORDERS = "moving.orders",
    NOTES = "moving.notes",
    DISPATCH = "moving.dispatch",
    REFUNDS = "moving.refunds",
    DEAD = "moving.dead";
  final JdbcTemplate db;
  final RabbitTemplate rabbit;
  final ObjectMapper json;

  public Bus(JdbcTemplate db, RabbitTemplate rabbit, ObjectMapper json) {
    this.db = db;
    this.rabbit = rabbit;
    this.json = json;
  }

  @Bean
  Declarables movingQueues() {
    return new Declarables(
      new Queue(ORDERS, true),
      new Queue(NOTES, true),
      new Queue(DISPATCH, true),
      new Queue(REFUNDS, true),
      new Queue(DEAD, true)
    );
  }

  public void emit(String queue, Map<String, Object> event) {
    emit(queue, event, 0);
  }

  // The W3C carrier is persisted with the event, not in a thread-local scheduler context.
  public void emit(String queue, Map<String, Object> event, int delaySeconds) {
    var body = new LinkedHashMap<>(event);
    body.put("eventId", UUID.randomUUID());
    body.put("trace", Telemetry.carrier());
    db.update(
      "insert into outbox(queue,body,available_at) values (?, ?, now()+make_interval(secs=>?))",
      queue,
      json.valueToTree(body).toString(),
      delaySeconds
    );
  }

  @Scheduled(fixedDelay = 450)
  @Transactional(rollbackFor = Exception.class)
  public void flush() throws Exception {
    for (var row : db.queryForList(
      "select * from outbox where available_at<=now() order by seq limit 30 for update skip locked"
    )) {
      String queue = row.get("queue").toString(),
        raw = row.get("body").toString();
      var payload = json.readTree(raw);
      Map<String, String> parent = new HashMap<>();
      payload
        .path("trace")
        .fields()
        .forEachRemaining(e -> parent.put(e.getKey(), e.getValue().asText()));
      Telemetry.scoped("publish " + queue, SpanKind.PRODUCER, parent, () -> {
        var confirm = new CorrelationData();
        var builder = MessageBuilder.withBody(raw.getBytes(java.nio.charset.StandardCharsets.UTF_8))
          .setContentType("application/json")
          .setDeliveryMode(MessageDeliveryMode.PERSISTENT);
        Telemetry.carrier().forEach(builder::setHeader);
        Telemetry.log(
          "publish " + queue,
          payload.path("orderId").asText(),
          payload.path("sagaId").asText(null)
        );
        rabbit.send("", queue, builder.build(), confirm);
        if (
          !confirm.getFuture().get(5, TimeUnit.SECONDS).isAck() || confirm.getReturned() != null
        ) throw new IllegalStateException("Broker did not route event");
        db.update("delete from outbox where seq=?", row.get("seq"));
      });
    }
  }
}

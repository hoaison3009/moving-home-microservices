package vn.move;

import static vn.move.Support.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.data.jpa.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Entity
@Table(name = "moving_orders")
class MovingOrder {

  @Id
  public UUID id = UUID.randomUUID();

  public UUID sagaId, customer, quote, mover;
  public String code = "CN-" + id.toString().substring(0, 8).toUpperCase(),
    contact,
    origin,
    destination,
    items;
  public Instant scheduled,
    created = Instant.now();
  public long total, revision;

  @Enumerated(EnumType.STRING)
  public OrderState status = OrderState.PENDING;
}

interface Orders extends JpaRepository<MovingOrder, UUID> {
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @org.springframework.data.jpa.repository.Query("select o from MovingOrder o where o.id=?1")
  Optional<MovingOrder> locked(UUID id);

  List<MovingOrder> findByCustomerOrderByCreatedDesc(UUID id);
  List<MovingOrder> findByMoverOrderByCreatedDesc(UUID id);
  List<MovingOrder> findAllByOrderByCreatedDesc();
}

@RestController
@RequestMapping("/orders")
public class OrderController {

  final BookingSaga saga;
  final Orders orders;
  final JdbcTemplate sql;
  final Bus bus;
  final ObjectMapper mapper;

  public OrderController(
    Orders orders,
    JdbcTemplate sql,
    Bus bus,
    ObjectMapper mapper,
    BookingSaga saga
  ) {
    this.saga = saga;
    this.orders = orders;
    this.sql = sql;
    this.bus = bus;
    this.mapper = mapper;
  }

  record Input(
    @NotBlank String contact,
    @NotBlank String origin,
    @NotBlank String destination,
    @NotBlank String items,
    @NotNull @Future Instant scheduled
  ) {}

  @PostMapping
  @Transactional
  MovingOrder create(@Valid @RequestBody Input body) {
    allow("CUSTOMER");
    check(
      !body.origin().trim().equalsIgnoreCase(body.destination().trim()),
      "Hai địa chỉ phải khác nhau"
    );
    var o = new MovingOrder();
    o.customer = actor();
    o.origin = body.origin();
    o.destination = body.destination();
    o.items = body.items();
    o.scheduled = body.scheduled();
    o.contact = body.contact();
    o = orders.saveAndFlush(o);
    recordChange(o, actor().toString());
    return o;
  }

  void recordChange(MovingOrder o, String who) {
    sql.update("insert into history(order_id,state,who) values(?,?,?)", o.id, o.status.name(), who);
    String audience = switch (o.status) {
      case PENDING, SURVEYING, CONFIRMED, CANCELLED -> "SALES";
      case DEPOSIT_PAID, RESERVING, REFUND_PENDING, DELIVERED, IN_PROGRESS -> "DISPATCHER";
      default -> "ADMIN";
    };
    bus.emit(
      Bus.NOTES,
      Map.of(
        "orderId",
        o.id,
        "code",
        o.code,
        "customer",
        o.customer,
        "state",
        o.status,
        "audience",
        audience,
        "sagaId",
        Objects.toString(o.sagaId, ""),
        "mover",
        Objects.toString(o.mover, "")
      )
    );
  }

  @GetMapping
  List<MovingOrder> all() {
    return switch (role()) {
      case "CUSTOMER" -> orders.findByCustomerOrderByCreatedDesc(actor());
      case "MOVER" -> orders.findByMoverOrderByCreatedDesc(actor());
      default -> {
        allow("ADMIN", "SALES", "DISPATCHER");
        yield orders.findAllByOrderByCreatedDesc();
      }
    };
  }

  void access(MovingOrder o) {
    if (!actor().equals(o.customer) && !actor().equals(o.mover)) allow("ADMIN", "SALES", "DISPATCHER");
  }

  @GetMapping("/{id}")
  MovingOrder get(@PathVariable UUID id) {
    var o = orders.findById(id).orElseThrow(Support::missing);
    access(o);
    return o;
  }

  @GetMapping("/{id}/history")
  List<?> history(@PathVariable UUID id) {
    get(id);
    return sql.queryForList("select state,who,at_time from history where order_id=? order by seq", id);
  }

  @PostMapping("/{id}/{action}")
  @Transactional
  MovingOrder change(
    @PathVariable UUID id,
    @PathVariable String action,
    @RequestBody Map<String, Object> data
  ) {
    var o = orders.locked(id).orElseThrow(Support::missing);
    access(o);
    switch (action) {
      case "survey" -> allow("ADMIN", "SALES");
      case "accept", "revise" -> {
        allow("CUSTOMER");
        check(o.quote != null && o.quote.toString().equals(data.get("quote")), "Báo giá đã thay đổi");
      }
      case "cancel" -> allow("CUSTOMER", "ADMIN", "SALES");
      default -> throw missing();
    }
    try {
      o.status = o.status.advance(action);
    } catch (IllegalStateException ex) {
      check(false, "Trạng thái đơn không phù hợp");
    }
    o.revision++;
    if (action.equals("accept")) saga.open(o);
    if (action.equals("revise")) {
      o.quote = null;
      o.total = 0;
    }
    recordChange(o, actor().toString());
    return o;
  }

  @GetMapping("/{id}/saga")
  List<?> steps(@PathVariable UUID id) {
    var order = get(id);
    return sql.queryForList(
      "select step,attempt,detail,trace_id,created from saga_steps where saga_id=? order by seq",
      order.sagaId
    );
  }

  @RabbitListener(queues = Bus.ORDERS)
  @Transactional(rollbackFor = Exception.class)
  public void consume(Message message) throws Exception {
    Telemetry.scoped(
      "consume moving.orders",
      io.opentelemetry.api.trace.SpanKind.CONSUMER,
      message.getMessageProperties().getHeaders(),
      () -> handle(message)
    );
  }

  private void handle(Message message) throws Exception {
    var e = mapper.readTree(message.getBody());
    if (
      sql.update(
        "insert into inbox values(?::uuid) on conflict do nothing",
        e.path("eventId").asText()
      ) == 0
    ) return;
    var o = orders.locked(UUID.fromString(e.path("orderId").asText())).orElseThrow(Support::missing);
    Telemetry.log("consume " + e.path("action").asText(), o.id, o.sagaId);
    if (e.path("action").asText().equals("assign")) {
      bus.emit(Bus.DEAD, Map.of("reason", "legacy assign", "event", e));
      return;
    }
    String action = saga.receive(o, e);
    if (action == null) return;
    // A proposal may arrive after cancellation or after a later revision.
    if (action.equals("quote") && e.path("revision").asLong() != o.revision) return;
    try {
      o.status = o.status.advance(action);
    } catch (IllegalStateException ex) {
      bus.emit(Bus.DEAD, Map.of("reason", "unexpected state", "event", e));
      return;
    }
    if (action.equals("quote")) {
      o.total = e.path("total").asLong();
      o.quote = UUID.fromString(e.path("quote").asText());
    }

    o.revision++;
    recordChange(o, action);
  }
}

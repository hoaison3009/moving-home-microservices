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

@RestController
public class PricingController {

  final JdbcTemplate db;
  final Bus bus;

  public PricingController(JdbcTemplate db, Bus bus) {
    this.db = db;
    this.bus = bus;
  }

  @GetMapping("/rates")
  Rates rates() {
    allow("SALES", "ADMIN");
    return db.queryForObject("select * from rates where id=1", (rs, i) ->
      new Rates(
        rs.getLong("truck"),
        rs.getLong("km"),
        rs.getLong("staff"),
        rs.getLong("stairs"),
        rs.getLong("packing"),
        rs.getLong("package_fee"),
        rs.getLong("hourly")
      )
    );
  }

  @PutMapping("/rates")
  Rates update(@Valid @RequestBody Rates r) {
    allow("ADMIN");
    db.update(
      "update rates set truck=?,km=?,staff=?,stairs=?,packing=?,package_fee=?,hourly=? where id=1",
      r.truck(),
      r.km(),
      r.staff(),
      r.stairs(),
      r.packing(),
      r.packageFee(),
      r.hourly()
    );
    return r;
  }

  @PostMapping("/quotations/preview")
  Cost preview(@Valid @RequestBody Proposal p) {
    return Pricing.calculate(p, rates());
  }

  @PostMapping("/quotations")
  @Transactional
  Map<String, Object> quote(@Valid @RequestBody Proposal p) {
    allow("ADMIN", "SALES");
    var o = order(p.orderId());
    check(o.status().equals("SURVEYING"), "Đơn chưa ở bước khảo sát");
    Cost c = preview(p);
    var id = UUID.randomUUID();
    db.update(
      "insert into quotations values(?,?,?,?,?,?,?,?,?,?,?,?,?,now())",
      id,
      o.id(),
      o.revision(),
      p.method(),
      p.units(),
      p.workers(),
      p.stairs(),
      p.packing(),
      c.base(),
      c.labor(),
      c.extra(),
      c.total(),
      p.note()
    );
    bus.emit(
      Bus.ORDERS,
      Map.of(
        "action",
        "quote",
        "orderId",
        o.id(),
        "revision",
        o.revision(),
        "quote",
        id,
        "total",
        c.total()
      )
    );
    return Map.of("id", id, "cost", c);
  }

  @GetMapping("/quotations/{id}")
  List<?> history(@PathVariable UUID id) {
    allow("ADMIN", "CUSTOMER", "SALES");
    order(id);
    return db.queryForList("select * from quotations where order_id=? order by revision desc", id);
  }
}

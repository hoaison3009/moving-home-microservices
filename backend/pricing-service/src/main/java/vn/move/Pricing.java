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

interface PricingStrategy {
  long price(int units);
}

record WithFee(PricingStrategy inner, long fee) implements PricingStrategy {
  public long price(int units) {
    return inner.price(units) + fee;
  }
}

record Rates(
  @Min(1) @Max(100000000) long truck,
  @Min(1) @Max(100000000) long km,
  @Min(1) @Max(100000000) long staff,
  @Min(1) @Max(100000000) long stairs,
  @Min(1) @Max(100000000) long packing,
  @Min(1) @Max(100000000) long packageFee,
  @Min(1) @Max(100000000) long hourly
) {}

record Proposal(
  @NotNull UUID orderId,
  @NotBlank String method,
  @Min(1) @Max(1000) int units,
  @Min(1) @Max(20) int workers,
  boolean stairs,
  boolean packing,
  String note
) {}

record Cost(long base, long labor, long extra, long total) {}

class Pricing {

  static Cost calculate(Proposal p, Rates r) {
    PricingStrategy strategy = switch (p.method()) {
      case "DISTANCE" -> n -> r.truck() + n * r.km();
      case "PACKAGE" -> n -> r.packageFee();
      case "HOURLY" -> n -> n * r.hourly();
      default -> throw new ResponseStatusException(
        HttpStatus.BAD_REQUEST,
        "Cách tính giá không hợp lệ"
      );
    };
    long base = strategy.price(p.units()),
      labor = r.staff() * p.workers();
    if (p.stairs()) strategy = new WithFee(strategy, r.stairs());
    if (p.packing()) strategy = new WithFee(strategy, r.packing());
    long subtotal = strategy.price(p.units());
    return new Cost(base, labor, subtotal - base, subtotal + labor);
  }
}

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

public enum OrderState {
  PENDING,
  SURVEYING,
  QUOTED,
  CONFIRMED,
  DEPOSIT_PAID,
  RESERVING,
  REFUND_PENDING,
  ASSIGNED,
  IN_PROGRESS,
  DELIVERED,
  COMPLETED,
  CANCELLED;

  public OrderState advance(String action) {
    if ("cancel".equals(action) && Set.of(PENDING, SURVEYING, QUOTED).contains(this)) return CANCELLED;
    if ("revise".equals(action) && this == QUOTED) return SURVEYING;
    return switch (this) {
      case PENDING -> require(action, "survey", SURVEYING);
      case SURVEYING -> require(action, "quote", QUOTED);
      case QUOTED -> require(action, "accept", CONFIRMED);
      case CONFIRMED -> require(action, "deposit", DEPOSIT_PAID);
      case DEPOSIT_PAID -> require(action, "hold", RESERVING);
      case RESERVING -> action.equals("assign")
        ? ASSIGNED
        : require(action, "compensate", REFUND_PENDING);
      case REFUND_PENDING -> require(action, "refunded", CANCELLED);
      case ASSIGNED -> require(action, "start", IN_PROGRESS);
      case IN_PROGRESS -> require(action, "deliver", DELIVERED);
      case DELIVERED -> require(action, "final", COMPLETED);
      default -> throw new IllegalStateException();
    };
  }

  private OrderState require(String got, String expected, OrderState next) {
    if (!expected.equals(got)) throw new IllegalStateException();
    return next;
  }
}

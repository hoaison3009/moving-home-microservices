package vn.move;

import static org.junit.jupiter.api.Assertions.*;
import static vn.move.Support.*;

import jakarta.persistence.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.data.jpa.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

class OrderStateTest {

  @Test
  void cycle() {
    var s = OrderState.PENDING;
    for (var action : List.of(
      "survey",
      "quote",
      "revise",
      "quote",
      "accept",
      "deposit",
      "hold",
      "assign",
      "start",
      "deliver",
      "final"
    ))
      s = s.advance(action);
    assertEquals(OrderState.COMPLETED, s);
  }

  @Test
  void guard() {
    assertThrows(IllegalStateException.class, () -> OrderState.PENDING.advance("deposit"));
    assertThrows(IllegalStateException.class, () -> OrderState.CONFIRMED.advance("cancel"));
    assertEquals(OrderState.CANCELLED, OrderState.QUOTED.advance("cancel"));
  }
}

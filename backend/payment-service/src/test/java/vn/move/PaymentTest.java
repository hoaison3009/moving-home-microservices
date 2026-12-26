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

class PaymentTest {

  @Test
  void rounding() {
    assertEquals(502500, PaymentController.amount(1675000, true));
    assertEquals(101, PaymentController.amount(101, true) + PaymentController.amount(101, false));
  }

  @Test
  void mock() {
    assertFalse(new MockAdapter().charge(1000, "FAIL"));
    assertTrue(new MockAdapter().charge(1000, "OK"));
  }
}

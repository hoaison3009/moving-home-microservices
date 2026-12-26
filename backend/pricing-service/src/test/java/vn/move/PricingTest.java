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

class PricingTest {

  Rates r = new Rates(500000, 15000, 200000, 200000, 150000, 1200000, 250000);

  @Test
  void distance() {
    assertEquals(
      new Cost(725000, 600000, 350000, 1675000),
      Pricing.calculate(new Proposal(null, "DISTANCE", 15, 3, true, true, ""), r)
    );
  }

  @Test
  void alternatives() {
    assertEquals(
      1400000,
      Pricing.calculate(new Proposal(null, "PACKAGE", 1, 1, false, false, ""), r).total()
    );
    assertEquals(
      850000,
      Pricing.calculate(new Proposal(null, "HOURLY", 2, 1, false, true, ""), r).total()
    );
  }
}

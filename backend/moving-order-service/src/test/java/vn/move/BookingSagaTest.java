package vn.move;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class BookingSagaTest {

  @Test
  void retryBudget() {
    assertEquals(2, BookingSaga.backoff(1));
    assertEquals(4, BookingSaga.backoff(2));
    assertEquals(0, BookingSaga.backoff(3));
  }

  @Test
  void noEarlyCancellation() {
    var state = OrderState.DEPOSIT_PAID.advance("hold").advance("compensate");
    assertThrows(IllegalStateException.class, () -> state.advance("assign"));
    assertEquals(OrderState.CANCELLED, state.advance("refunded"));
  }
}

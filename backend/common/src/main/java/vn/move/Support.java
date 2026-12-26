package vn.move;

import static vn.move.Support.*;

import jakarta.persistence.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.jpa.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.context.request.*;
import org.springframework.web.server.ResponseStatusException;

public class Support {

  public static String env(String key, String fallback) {
    return System.getenv().getOrDefault(key, fallback);
  }

  public static String header(String key) {
    HttpServletRequest req = (
      (ServletRequestAttributes) RequestContextHolder.currentRequestAttributes()
    ).getRequest();
    return req.getHeader(key);
  }

  public static UUID actor() {
    return UUID.fromString(header("x-user"));
  }

  public static String role() {
    return header("x-role");
  }

  public static void allow(String... roles) {
    if (role() == null || !Arrays.asList(roles).contains(role())) throw new ResponseStatusException(
      HttpStatus.FORBIDDEN,
      "Bạn không có quyền thực hiện thao tác này"
    );
  }

  public static void check(boolean ok, String msg) {
    if (!ok) throw new ResponseStatusException(HttpStatus.CONFLICT, msg);
  }

  public static ResponseStatusException missing() {
    return new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy bản ghi");
  }

  public record Snapshot(
    UUID id,
    UUID customer,
    String status,
    long total,
    long revision,
    String code,
    UUID sagaId
  ) {}

  public static Snapshot order(UUID id) {
    try {
      return RestClient.create(env("ORDER_URL", "http://localhost:8082"))
        .get()
        .uri("/orders/" + id)
        .header("x-user", actor().toString())
        .header("x-role", role())
        .retrieve()
        .body(Snapshot.class);
    } catch (RestClientResponseException e) {
      throw new ResponseStatusException(e.getStatusCode(), "Không truy cập được đơn hàng");
    }
  }
}

@RestControllerAdvice
class Errors {

  @ExceptionHandler(DataIntegrityViolationException.class)
  @ResponseStatus(HttpStatus.CONFLICT)
  Map<String, String> conflict() {
    return Map.of("message", "Dữ liệu trùng hoặc đã được xử lý");
  }
}

@RestController
class Health {

  @GetMapping("/health")
  Map<String, String> health() {
    return Map.of("status", "UP");
  }
}

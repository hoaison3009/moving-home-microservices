package vn.move;

import static vn.move.Support.*;

import com.auth0.jwt.JWT;
import com.auth0.jwt.algorithms.Algorithm;
import com.auth0.jwt.exceptions.JWTVerificationException;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.boot.CommandLineRunner;
import org.springframework.data.jpa.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Entity
@Table(name = "accounts")
class Account {

  @Id
  public UUID id = UUID.randomUUID();

  public String username, name, role;
  public boolean active = true;

  @JsonIgnore
  public String hash;

  @JsonIgnore
  public int generation;
}

interface Accounts extends JpaRepository<Account, UUID> {
  Optional<Account> findByUsername(String username);
}

@RestController
public class IdentityController implements CommandLineRunner {

  final Accounts users;
  final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
  final Algorithm algorithm = Algorithm.HMAC256(
    env("JWT_SECRET", "moving-local-2026-only-secret-for-demo")
  );
  static final List<String> ROLES = List.of("CUSTOMER", "SALES", "DISPATCHER", "MOVER", "ADMIN");

  public IdentityController(Accounts users) {
    this.users = users;
  }

  record Credentials(
    @Pattern(regexp = "[a-zA-Z0-9_.-]{3,60}") @NotBlank String username,
    @Size(min = 8, max = 50) @NotBlank String password,
    String name,
    String role
  ) {}

  Account create(Credentials c, String role) {
    check(ROLES.contains(role), "Vai trò không hợp lệ");
    check(c.name() != null && !c.name().isBlank() && c.name().length() <= 90, "Cần nhập họ tên");
    Account a = new Account();
    a.name = c.name().trim();
    a.username = c.username().toLowerCase(Locale.ROOT);
    a.role = role;
    a.hash = encoder.encode(c.password());
    return users.save(a);
  }

  @Override
  @Transactional
  public void run(String... args) {
    if (users.count() != 0) return;
    String[] names = {
      "Minh Anh",
      "Hoài An",
      "Tuấn Minh",
      "Quốc Huy",
      "Quản trị viên",
      "Đức Nam",
      "Thu Hà",
    };
    int i = 0;
    for (String user : List.of(
      "customer",
      "sales",
      "dispatcher",
      "mover",
      "admin",
      "mover2",
      "customer2"
    )) {
      create(
        new Credentials(user, "Demo@123", names[i++], null),
        user.replace("2", "").toUpperCase(Locale.ROOT)
      );
    }
  }

  @PostMapping("/auth/register")
  Account register(@Valid @RequestBody Credentials c) {
    return create(c, "CUSTOMER");
  }

  String token(Account a, String kind, long minutes) {
    return JWT.create()
      .withSubject(a.id.toString())
      .withClaim("generation", a.generation)
      .withClaim("kind", kind)
      .withExpiresAt(Instant.now().plusSeconds(minutes * 60))
      .sign(algorithm);
  }

  Map<String, Object> session(Account a) {
    return Map.of("user", a, "token", token(a, "access", 60), "refresh", token(a, "refresh", 1440));
  }

  ResponseStatusException denied() {
    return new ResponseStatusException(
      HttpStatus.UNAUTHORIZED,
      "Thông tin đăng nhập sai hoặc phiên hết hạn"
    );
  }

  @PostMapping("/auth/login")
  Map<String, Object> login(@RequestBody Credentials c) {
    var a = users
      .findByUsername(Objects.toString(c.username(), "").toLowerCase(Locale.ROOT))
      .orElseThrow(this::denied);
    if (!a.active || !encoder.matches(Objects.toString(c.password(), ""), a.hash)) throw denied();
    return session(a);
  }

  Account verify(String raw, String kind) {
    try {
      var jwt = JWT.require(algorithm).withClaim("kind", kind).build().verify(raw);
      var a = users.findById(UUID.fromString(jwt.getSubject())).orElseThrow(this::denied);
      if (!a.active || a.generation != jwt.getClaim("generation").asInt()) throw denied();
      return a;
    } catch (JWTVerificationException | IllegalArgumentException ex) {
      throw denied();
    }
  }

  @GetMapping("/auth/me")
  Account me(@RequestHeader(value = "Authorization", defaultValue = "") String bearer) {
    if (!bearer.startsWith("Bearer ")) throw denied();
    return verify(bearer.substring(7), "access");
  }

  @PostMapping("/auth/refresh")
  Map<String, Object> refresh(@RequestBody Map<String, String> body) {
    return session(verify(body.getOrDefault("refresh", ""), "refresh"));
  }

  @PostMapping("/auth/logout")
  @Transactional
  void logout() {
    users.findById(actor()).orElseThrow().generation++;
  }

  @GetMapping("/users")
  List<Account> list() {
    allow("ADMIN", "DISPATCHER");
    return users
      .findAll()
      .stream()
      .filter(a -> role().equals("ADMIN") || (a.role.equals("MOVER") && a.active))
      .toList();
  }

  @PostMapping("/users")
  Account add(@Valid @RequestBody Credentials c) {
    allow("ADMIN");
    return create(c, c.role());
  }

  @PostMapping("/users/{id}/toggle")
  @Transactional
  Account toggle(@PathVariable UUID id) {
    allow("ADMIN");
    check(!actor().equals(id), "Không thể tự khóa");
    var a = users.findById(id).orElseThrow(Support::missing);
    a.active = !a.active;
    a.generation++;
    return a;
  }

  @PostMapping("/auth/password")
  @Transactional
  void password(@RequestBody Map<String, String> body) {
    var a = users.findById(actor()).orElseThrow();
    String next = body.getOrDefault("next", "");
    check(
      encoder.matches(body.getOrDefault("password", ""), a.hash) &&
        next.length() >= 8 &&
        next.length() <= 50,
      "Mật khẩu cũ sai hoặc mật khẩu mới không hợp lệ"
    );
    a.hash = encoder.encode(next);
    a.generation++;
  }
}

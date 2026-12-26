package vn.move;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.opentelemetry.api.GlobalOpenTelemetry;
import io.opentelemetry.api.trace.*;
import io.opentelemetry.api.trace.propagation.W3CTraceContextPropagator;
import io.opentelemetry.context.*;
import io.opentelemetry.context.propagation.*;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.*;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

public final class Telemetry {

  private static final ObjectMapper json = new ObjectMapper();
  private static final TextMapPropagator w3c = W3CTraceContextPropagator.getInstance();
  private static final TextMapGetter<Map<String, ?>> getter = new TextMapGetter<>() {
    public Iterable<String> keys(Map<String, ?> c) {
      return c.keySet();
    }

    public String get(Map<String, ?> c, String name) {
      return Objects.toString(c.get(name), null);
    }
  };

  public static String id() {
    return Span.current().getSpanContext().getTraceId();
  }

  public static Map<String, String> carrier() {
    Map<String, String> headers = new HashMap<>();
    w3c.inject(Context.current(), headers, Map::put);
    return headers;
  }

  public static void log(String name, Object order, Object saga) {
    var sc = Span.current().getSpanContext();
    if (order != null) Span.current().setAttribute("order.id", order.toString());
    if (saga != null) Span.current().setAttribute("saga.id", saga.toString());
    var line = new LinkedHashMap<String, Object>();
    line.put("service", System.getenv("OTEL_SERVICE_NAME"));
    line.put("event", name);
    line.put("traceId", sc.getTraceId());
    line.put("spanId", sc.getSpanId());
    if (order != null) line.put("orderId", order);
    if (saga != null) line.put("sagaId", saga);
    System.out.println(json.valueToTree(line));
  }

  public interface Action {
    void run() throws Exception;
  }

  public static void scoped(
    String name,
    SpanKind kind,
    Map<String, ?> headers,
    Action action
  ) throws Exception {
    Context parent = w3c.extract(Context.root(), headers, getter);
    Span span = GlobalOpenTelemetry.getTracer("moving-home")
      .spanBuilder(name)
      .setSpanKind(kind)
      .setParent(parent)
      .startSpan();
    try (Scope scope = span.makeCurrent()) {
      action.run();
    } catch (Exception ex) {
      span.recordException(ex);
      span.setStatus(StatusCode.ERROR);
      throw ex;
    } finally {
      span.end();
    }
  }
}

@Component
class TraceFilter extends OncePerRequestFilter {

  @Override
  protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
    throws IOException, ServletException
  {
    try {
      chain.doFilter(req, res);
    } finally {
      if (!"/health".equals(req.getRequestURI())) Telemetry.log(
        req.getMethod() + " " + req.getRequestURI() + " " + res.getStatus(),
        null,
        null
      );
    }
  }
}

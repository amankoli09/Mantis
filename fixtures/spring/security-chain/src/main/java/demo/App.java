package demo;
import org.springframework.web.bind.annotation.*;
@RestController class App {
  @GetMapping("/public/ping") Object ping() { return null; }
  @GetMapping("/private/me") Object me() { return null; }
}
class Security { void rules(Object http) { http.requestMatchers("/public/**").permitAll().requestMatchers("/private/**").authenticated(); } }

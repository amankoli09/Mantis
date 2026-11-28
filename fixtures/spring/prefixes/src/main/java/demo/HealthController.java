package demo;
import org.springframework.web.bind.annotation.*;
@RestController
class HealthController { @GetMapping("/health") String health() { return "ok"; } }

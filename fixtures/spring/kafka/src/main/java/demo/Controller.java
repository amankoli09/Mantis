package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping("/event") Object event() { kafka.send("topic", "x"); return null; } }

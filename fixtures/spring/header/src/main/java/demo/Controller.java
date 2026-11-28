package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/h") Object h(@RequestHeader("X-Trace") String trace) { return null; } }

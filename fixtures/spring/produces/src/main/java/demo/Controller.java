package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping(value="/export", produces="application/json") Object get() { return null; } }

package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/users/{id:[0-9]+}") Object user(@PathVariable String id) { return null; } }

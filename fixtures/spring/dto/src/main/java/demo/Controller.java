package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping("/dto") Object create(@RequestBody Input input) { return input; } }
class Input { String firstName; }

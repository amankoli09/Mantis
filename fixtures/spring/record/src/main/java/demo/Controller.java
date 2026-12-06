package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping("/record") Object create(@RequestBody Input input) { return input; } }
record Input(String displayName, int age) {}

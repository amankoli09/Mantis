package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping("/generic") Object create(@RequestBody java.util.List<String> values) { return values; } }

package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/q") Object q(@RequestParam(defaultValue="10") int limit) { return null; } }

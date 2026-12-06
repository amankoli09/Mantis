package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/search") Object search(@ModelAttribute Filter filter) { return null; } }
class Filter { String q; }

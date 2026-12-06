package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/c") Object c(@CookieValue("sid") String sid) { return null; } }

package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping(value="/upload", consumes="application/json") Object post() { return null; } }

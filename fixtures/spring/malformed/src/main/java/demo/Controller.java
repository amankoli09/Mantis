package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/broken") Object broken( { return null; }

package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @HeadMapping("/resource") Object head() { return null; } }

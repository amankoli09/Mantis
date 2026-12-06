package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/remote") Object remote() { client.get(); return null; } }

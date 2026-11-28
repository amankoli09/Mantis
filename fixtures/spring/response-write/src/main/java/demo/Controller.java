package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping("/reply") Object reply() { response.send("ok"); return null; } }

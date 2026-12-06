package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping("/part") Object part(@RequestPart("file") Object file) { return null; } }

package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping("/body") Object body(@RequestBody Payload payload) { return payload; } }

package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @PostMapping("/save") Object save() { repository.save(new Object()); return null; } }

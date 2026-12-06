package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/cars/{id}") Object car(@MatrixVariable String color) { return null; } }

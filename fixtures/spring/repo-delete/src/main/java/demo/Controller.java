package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @DeleteMapping("/remove") void remove() { repository.deleteById("x"); } }

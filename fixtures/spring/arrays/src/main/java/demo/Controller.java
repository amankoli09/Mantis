package demo; import org.springframework.web.bind.annotation.*;
@RestController @RequestMapping({"/a", "/b"}) class Controller { @GetMapping({"/one", "/two"}) Object all() { return null; } }

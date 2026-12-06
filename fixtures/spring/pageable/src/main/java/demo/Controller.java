package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @GetMapping("/pages") Object page(Pageable page) { return null; } }

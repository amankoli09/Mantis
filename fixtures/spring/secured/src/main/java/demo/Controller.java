package demo; import org.springframework.web.bind.annotation.*; import org.springframework.security.access.annotation.*;
@RestController class Controller { @Secured("ROLE_ADMIN") @GetMapping("/admin") Object admin() { return null; } }

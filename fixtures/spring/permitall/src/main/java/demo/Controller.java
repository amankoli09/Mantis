package demo; import org.springframework.web.bind.annotation.*; import jakarta.annotation.security.*;
@RestController class Controller { @PermitAll @GetMapping("/public") Object open() { return null; } }

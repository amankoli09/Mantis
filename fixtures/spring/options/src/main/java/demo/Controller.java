package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @OptionsMapping("/resource") Object options() { return null; } }

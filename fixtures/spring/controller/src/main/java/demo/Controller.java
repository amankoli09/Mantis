package demo; import org.springframework.web.bind.annotation.*;
@Controller @RequestMapping("/ui") class Controller { @GetMapping("/home") String home() { return "home"; } }

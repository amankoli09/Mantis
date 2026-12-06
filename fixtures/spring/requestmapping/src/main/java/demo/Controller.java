package demo; import org.springframework.web.bind.annotation.*;
@RestController class Controller { @RequestMapping(value="/items", method=RequestMethod.POST) Object create() { return null; } }

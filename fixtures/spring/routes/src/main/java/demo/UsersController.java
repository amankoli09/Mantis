package demo;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping(path = {"/api", "/v2"}, produces = "application/json")
class UsersController {
  @GetMapping({"/users", "/people"})
  Object list(@RequestParam(name = "q", required = false) String query) { return null; }
  @PostMapping("/users/{id:[0-9]+}")
  Object save(@PathVariable String id, @RequestBody User body) { repo.save(body); return body; }
}

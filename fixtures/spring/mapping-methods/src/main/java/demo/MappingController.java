package demo;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/things")
class MappingController {
  @RequestMapping(path = "/batch", method = {RequestMethod.GET, RequestMethod.HEAD})
  Object batch() { return null; }
  @PutMapping(path = "/{id}")
  Object replace(@PathVariable String id) { return null; }
  @PatchMapping("/{id}")
  Object patch(@PathVariable String id) { return null; }
  @DeleteMapping("/{id}")
  void delete(@PathVariable String id) { service.delete(id); }
  @RequestMapping("/any")
  Object any() { return null; }
}

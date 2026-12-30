using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class ItemsController : ControllerBase
{
    [HttpGet]
    public IActionResult Index() => Ok();

    [HttpGet("{id}")]
    public IActionResult Show(int id) => Ok();

    [HttpDelete("{id}")]
    public IActionResult Delete(int id) => NoContent();
}

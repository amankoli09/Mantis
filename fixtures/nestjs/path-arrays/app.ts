@Controller({ path: ['users', 'accounts'] })
class UsersController {
  @Get(['active', 'recent'])
  list() {}
}

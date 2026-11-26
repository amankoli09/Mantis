import { Controller, Get, UseGuards } from '@nestjs/common';

class JwtAuthGuard {}
class RoleGuard {}

@Controller('account')
@UseGuards(JwtAuthGuard)
export class AccountController {
  @Get('me')
  me() { return {}; }

  @Get('admin')
  @UseGuards(RoleGuard)
  admin() { return {}; }
}

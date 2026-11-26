import { Controller, Get, UseGuards } from '@nestjs/common';

class ApiKeyGuard {}
@Controller('guard')
@UseGuards(ApiKeyGuard)
export class GuardController {
  @Get()
  list() { return []; }
}


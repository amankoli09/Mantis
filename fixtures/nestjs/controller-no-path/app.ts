import { Controller, Get } from '@nestjs/common';

@Controller
export class DecoratorController {
  @Get('item')
  item() { return {}; }
}


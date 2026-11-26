import { Controller, Get } from '@nestjs/common';

const BASE = 'constant-controller';
@Controller(BASE)
export class ConstantController {
  @Get('item')
  item() { return {}; }
}


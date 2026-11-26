import { Controller, Get } from '@nestjs/common';

declare const prefix: string;
@Controller(prefix)
export class DynamicController {
  @Get('item')
  list() { return []; }
}


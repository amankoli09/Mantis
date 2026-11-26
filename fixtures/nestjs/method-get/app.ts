import { Controller, Get } from '@nestjs/common';

@Controller('method-get')
export class MethodGetController {
  @Get('item')
  handle() { return {}; }
}


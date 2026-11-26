import { Controller, Get } from '@nestjs/common';

@Controller('empty')
export class EmptyController {
  @Get()
  list() { return []; }
}


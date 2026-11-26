import { Controller, Get } from '@nestjs/common';

@Controller('template')
export class TemplateController {
  @Get(`item`)
  item() { return {}; }
}


import { Controller, Options } from '@nestjs/common';

@Controller('method-options')
export class MethodOptionsController {
  @Options('item')
  handle() { return {}; }
}


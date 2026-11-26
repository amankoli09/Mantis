import { Controller, Head } from '@nestjs/common';

@Controller('method-head')
export class MethodHeadController {
  @Head('item')
  handle() { return {}; }
}


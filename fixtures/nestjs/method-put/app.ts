import { Controller, Put } from '@nestjs/common';

@Controller('method-put')
export class MethodPutController {
  @Put('item')
  handle() { return {}; }
}


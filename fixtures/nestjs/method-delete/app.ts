import { Controller, Delete } from '@nestjs/common';

@Controller('method-delete')
export class MethodDeleteController {
  @Delete('item')
  handle() { return {}; }
}


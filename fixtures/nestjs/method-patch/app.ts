import { Controller, Patch } from '@nestjs/common';

@Controller('method-patch')
export class MethodPatchController {
  @Patch('item')
  handle() { return {}; }
}


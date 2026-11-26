import { Controller, Post } from '@nestjs/common';

@Controller('method-post')
export class MethodPostController {
  @Post('item')
  handle() { return {}; }
}


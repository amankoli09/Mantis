import { All, Controller } from '@nestjs/common';

@Controller('all')
export class AllController {
  @All('item')
  handle() { return {}; }
}


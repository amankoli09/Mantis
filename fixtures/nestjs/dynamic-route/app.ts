import { Controller, Get } from '@nestjs/common';

declare const suffix: string;
@Controller('dynamic')
export class DynamicRouteController {
  @Get(suffix)
  list() { return []; }
}


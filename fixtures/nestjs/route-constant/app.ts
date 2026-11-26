import { Controller, Get } from '@nestjs/common';

const ROUTE = 'constant-route';
@Controller('constants')
export class RouteConstantController {
  @Get(ROUTE)
  item() { return {}; }
}


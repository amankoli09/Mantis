import { Controller, Get, Query } from '@nestjs/common';

@Controller('query')
export class QueryController {
  @Get()
  list(@Query('page') page: string) { return page; }
}


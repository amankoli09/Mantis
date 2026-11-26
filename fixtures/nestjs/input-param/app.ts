import { Controller, Get, Param } from '@nestjs/common';

@Controller('param')
export class ParamController {
  @Get(':id')
  get(@Param('id') id: string) { return id; }
}


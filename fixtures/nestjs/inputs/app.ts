import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';

class CreateItem { name!: string; }

@Controller('items')
export class ItemsController {
  @Get(':id')
  read(@Param('id') id: string, @Query('page') page: string, @Headers('x-request-id') requestId: string) { return { id, page, requestId }; }

  @Post()
  create(@Body() body: CreateItem) { return body; }
}

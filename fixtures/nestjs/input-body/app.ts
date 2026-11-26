import { Body, Controller, Post } from '@nestjs/common';

@Controller('body')
export class BodyController {
  @Post()
  create(@Body() body: unknown) { return body; }
}


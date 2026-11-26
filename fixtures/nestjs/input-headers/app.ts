import { Controller, Get, Headers } from '@nestjs/common';

@Controller('headers')
export class HeadersController {
  @Get()
  show(@Headers('x-request-id') requestId: string) { return requestId; }
}


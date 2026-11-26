import { Controller, Get } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

@Controller('reports')
export class ReportsController {
  @Get(':id')
  read() { return {}; }
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api/v1');
}
declare const AppModule: unknown;

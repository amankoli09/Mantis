import { Controller, Get, Module } from '@nestjs/common';

@Controller('registered')
class RegisteredController {
  @Get()
  list() { return []; }
}

@Controller('orphan')
class OrphanController {
  @Get()
  list() { return []; }
}

const dynamicControllers = [OrphanController];

@Module({ controllers: [RegisteredController], providers: [RegisteredController] })
export class AppModule {}

@Module({ controllers: dynamicControllers })
export class DynamicModule {}

import { Controller, Get, Post, Put, Patch, Delete, Head, Options, All } from '@nestjs/common';

const ROOT = 'users';

@Controller(ROOT)
export class UsersController {
  @Get()
  list() { return []; }

  @Get(':id')
  getOne() { return {}; }

  @Post('')
  create() { return {}; }

  @Put(':id')
  replace() { return {}; }

  @Patch(':id')
  update() { return {}; }

  @Delete(':id')
  remove() { return {}; }

  @Head('status')
  status() { return; }

  @Options('options')
  options() { return; }

  @All('proxy')
  proxy() { return {}; }
}

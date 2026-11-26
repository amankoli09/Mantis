import { Controller, Delete, Get, Post } from '@nestjs/common';

@Controller('files')
export class FilesController {
  @Get()
  list() { return this.repository.find(); }

  @Post()
  create() { return this.prisma.file.create({ data: {} }); }

  @Delete(':id')
  remove() { return this.storage.unlink('temporary-file'); }
}

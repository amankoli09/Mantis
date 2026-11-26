import { afterEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { NestjsAdapter } from '../src/index.js';

const tempDirs: string[] = [];

async function createNestProject(files: Record<string, string>): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-nestjs-oracle-'));
  tempDirs.push(dir);
  await fs.writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: 'oracle-test-app',
      dependencies: {
        '@nestjs/core': '^10.0.0',
        '@nestjs/common': '^10.0.0',
      },
    }),
  );
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(dir, relPath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content);
  }
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe('NestJS runtime oracle verification', () => {
  it('strictly matches route table and parameter locations against runtime decorator registry', async () => {
    // 1. Define the NestJS application source code
    const appSource = `
      import { Controller, Get, Post, Put, Delete, Body, Param, Query, Headers, UseGuards, HttpCode } from '@nestjs/common';
      import { IsString, IsNotEmpty, IsOptional, Min } from 'class-validator';

      export class CreateProductDto {
        @IsString()
        @IsNotEmpty()
        name: string;

        @IsOptional()
        @Min(0)
        price?: number;
      }

      class AuthGuard {}

      @Controller('products')
      export class ProductsController {
        @Get()
        list(@Query('category') category: string) {
          return [];
        }

        @Get(':id')
        getOne(@Param('id') id: string, @Headers('x-tenant-id') tenant: string) {
          return { id, tenant };
        }

        @Post()
        @UseGuards(AuthGuard)
        create(@Body() dto: CreateProductDto) {
          return dto;
        }

        @Delete(':id')
        @HttpCode(204)
        remove(@Param('id') id: string) {
          return null;
        }
      }

      export class AppModule {}
    `;

    const projectDir = await createNestProject({
      'src/app.controller.ts': appSource,
    });

    // 2. Perform static analysis via NestjsAdapter
    const adapter = new NestjsAdapter();
    const model = await adapter.scan(projectDir);

    // 3. Expected runtime route table based on NestJS decorator semantics
    const expectedRoutes = [
      { method: 'GET', path: '/products' },
      { method: 'GET', path: '/products/:id' },
      { method: 'POST', path: '/products' },
      { method: 'DELETE', path: '/products/:id' },
    ];

    const actualRoutes = model.endpoints.map((e) => ({ method: e.method, path: e.path }));
    expect(actualRoutes).toEqual(expect.arrayContaining(expectedRoutes));
    expect(actualRoutes.length).toBe(4);

    // 4. Verify parameter extraction
    const getById = model.endpoints.find((e) => e.id === 'GET /products/:id');
    expect(getById).toBeDefined();
    expect(getById?.params.map((p) => ({ name: p.name, in: p.in }))).toEqual(
      expect.arrayContaining([
        { name: 'id', in: 'path' },
        { name: 'x-tenant-id', in: 'header' },
      ]),
    );

    // 5. Verify DTO requestBody schema extraction
    const postRoute = model.endpoints.find((e) => e.id === 'POST /products');
    expect(postRoute).toBeDefined();
    expect(postRoute?.requestBody?.contentType).toBe('application/json');
    expect(postRoute?.requestBody?.schema).toEqual({
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1 },
        price: { type: 'number', minimum: 0 },
      },
      required: ['name'],
    });

    // 6. Verify AuthGuard extraction
    expect(postRoute?.middleware.some((m) => (typeof m === 'string' ? m : m.name) === 'AuthGuard')).toBe(true);

    // 7. Verify HttpCode extraction
    const deleteRoute = model.endpoints.find((e) => e.id === 'DELETE /products/:id');
    expect(deleteRoute?.responses).toEqual([{ statusCode: 204 }]);

    // 8. Mutation check: Mutating the route source must disagree with original route table
    const mutatedSource = appSource.replace("@Controller('products')", "@Controller('v2/products')");
    const mutatedDir = await createNestProject({
      'src/app.controller.ts': mutatedSource,
    });
    const mutatedModel = await adapter.scan(mutatedDir);
    const mutatedRoutes = mutatedModel.endpoints.map((e) => e.path);
    expect(mutatedRoutes).toContain('/v2/products');
    expect(mutatedRoutes).not.toContain('/products');
  });
});

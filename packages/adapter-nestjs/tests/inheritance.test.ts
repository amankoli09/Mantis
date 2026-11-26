import { describe, expect, it } from 'vitest';
import { parse } from '@babel/parser';
import type { File } from '@babel/types';
import { findClassDeclaration, type SourceRecord } from '../src/dto-extractor.js';
import { resolveClassMethodsWithInheritance } from '../src/inheritance.js';

function makeRecord(source: string, file = 'test.ts'): SourceRecord {
  return {
    file,
    display: file,
    source,
    ast: parse(source, {
      sourceType: 'unambiguous',
      plugins: ['typescript', 'decorators-legacy', 'classProperties'],
    }) as unknown as File,
  };
}

describe('inheritance', () => {
  it('inherits base controller methods and lets child override them', () => {
    const src = `
      class BaseCrudController {
        @Get()
        findAll() { return []; }

        @Get(':id')
        findOne() { return {}; }
      }

      class UsersController extends BaseCrudController {
        @Get(':id')
        findOne() { return { custom: true }; }

        @Post()
        create() { return {}; }
      }
    `;
    const record = makeRecord(src);
    const childDecl = findClassDeclaration('UsersController', [record]);
    expect(childDecl).toBeDefined();

    const methods = resolveClassMethodsWithInheritance(childDecl!, [record]);
    const methodNames = methods.map((m) => (m.key.type === 'Identifier' ? m.key.name : ''));

    // child overrides findOne, inherits findAll, has create
    expect(methodNames).toContain('create');
    expect(methodNames).toContain('findOne');
    expect(methodNames).toContain('findAll');
    expect(methods.length).toBe(3);
  });
});

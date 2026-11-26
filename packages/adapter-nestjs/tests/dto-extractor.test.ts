import { describe, expect, it } from 'vitest';
import { parse } from '@babel/parser';
import type { File } from '@babel/types';
import { extractDtoSchema, findClassDeclaration, type SourceRecord } from '../src/dto-extractor.js';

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

describe('dto-extractor', () => {
  it('extracts class-validator properties with types, constraints, and required fields', () => {
    const src = `
      export class CreateUserDto {
        @IsString()
        @IsNotEmpty()
        name: string;

        @IsEmail()
        @IsOptional()
        email?: string;

        @IsNumber()
        @Min(18)
        @Max(120)
        age: number;

        @IsBoolean()
        @IsOptional()
        active?: boolean;
      }
    `;
    const record = makeRecord(src);
    const classDecl = findClassDeclaration('CreateUserDto', [record]);
    expect(classDecl).toBeDefined();

    const schema = extractDtoSchema(classDecl!, [record]);
    expect(schema).toBeDefined();
    expect(schema?.type).toBe('object');
    expect(schema?.properties.name).toEqual({ type: 'string', minLength: 1 });
    expect(schema?.properties.email).toEqual({ type: 'string', format: 'email' });
    expect(schema?.properties.age).toEqual({ type: 'number', minimum: 18, maximum: 120 });
    expect(schema?.properties.active).toEqual({ type: 'boolean' });
    expect(schema?.required).toEqual(['name', 'age']);
  });

  it('resolves nested DTOs across records', () => {
    const addressSrc = `
      export class AddressDto {
        @IsString()
        street: string;

        @IsString()
        city: string;
      }
    `;
    const userSrc = `
      export class UserProfileDto {
        @IsString()
        username: string;

        address: AddressDto;
      }
    `;
    const records = [makeRecord(addressSrc, 'address.dto.ts'), makeRecord(userSrc, 'user.dto.ts')];
    const userDecl = findClassDeclaration('UserProfileDto', records);
    expect(userDecl).toBeDefined();

    const schema = extractDtoSchema(userDecl!, records);
    expect(schema).toBeDefined();
    expect(schema?.properties.username).toEqual({ type: 'string' });
    expect(schema?.properties.address).toMatchObject({
      type: 'object',
      properties: {
        street: { type: 'string' },
        city: { type: 'string' },
      },
    });
  });

  it('returns undefined if class has no class-validator decorators', () => {
    const src = `
      export class PlainClass {
        name: string;
        count: number;
      }
    `;
    const record = makeRecord(src);
    const classDecl = findClassDeclaration('PlainClass', [record]);
    expect(classDecl).toBeDefined();
    expect(extractDtoSchema(classDecl!, [record])).toBeUndefined();
  });
});

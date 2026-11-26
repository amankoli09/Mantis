import { describe, expect, it } from 'vitest';
import { parsePythonFile } from '../src/python-parser.js';
import { PydanticModelRegistry } from '../src/pydantic.js';

describe('FastAPI Pydantic schema extractor', () => {
  it('extracts BaseModel fields with types and constraints', () => {
    const code = `from pydantic import BaseModel, Field

class Item(BaseModel):
    name: str = Field(..., min_length=2, max_length=50)
    price: float = Field(0.0, gt=0, le=1000)
    is_offer: bool = False
`;
    const parsed = parsePythonFile('models.py', code);
    const registry = new PydanticModelRegistry();
    registry.registerFile(parsed);

    expect(registry.isModel('Item')).toBe(true);
    const schema = registry.generateSchema('Item');
    expect(schema).toBeDefined();
    expect(schema?.type).toBe('object');
    expect(schema?.required).toContain('name');
    expect(schema?.properties?.name).toMatchObject({
      type: 'string',
      min_length: 2,
      max_length: 50,
    });
    expect(schema?.properties?.price).toMatchObject({
      type: 'number',
      gt: 0,
      le: 1000,
    });
  });

  it('respects Field(alias="wire_name")', () => {
    const code = `from pydantic import BaseModel, Field

class UserProfile(BaseModel):
    first_name: str = Field(alias="firstName")
    tax_id: str = Field(..., alias="taxId")
`;
    const parsed = parsePythonFile('user.py', code);
    const registry = new PydanticModelRegistry();
    registry.registerFile(parsed);

    const schema = registry.generateSchema('UserProfile');
    expect(schema?.properties?.firstName).toBeDefined();
    expect(schema?.properties?.taxId).toBeDefined();
    expect(schema?.properties?.first_name).toBeUndefined();
    expect(schema?.required).toContain('taxId');
  });

  it('resolves model inheritance across classes', () => {
    const code = `from pydantic import BaseModel

class BaseItem(BaseModel):
    id: int
    name: str

class ExtendedItem(BaseItem):
    description: str = ""
    rating: float = 5.0
`;
    const parsed = parsePythonFile('inheritance.py', code);
    const registry = new PydanticModelRegistry();
    registry.registerFile(parsed);

    expect(registry.isModel('ExtendedItem')).toBe(true);
    const schema = registry.generateSchema('ExtendedItem');
    expect(Object.keys(schema?.properties ?? {})).toEqual(['id', 'name', 'description', 'rating']);
  });

  it('handles nested models and list of models', () => {
    const code = `from pydantic import BaseModel
from typing import List

class Tag(BaseModel):
    label: str

class Article(BaseModel):
    title: str
    tags: List[Tag]
`;
    const parsed = parsePythonFile('nested.py', code);
    const registry = new PydanticModelRegistry();
    registry.registerFile(parsed);

    const schema = registry.generateSchema('Article');
    expect(schema?.properties?.tags).toMatchObject({
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
        },
      },
    });
  });
});

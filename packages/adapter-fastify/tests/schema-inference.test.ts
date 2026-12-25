import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

async function scan(source: string) {
  const root = await mkdtemp(
    path.join(tmpdir(), 'mantis-fastify-schema-')
  );

  try {
    await writeFile(path.join(root, 'package.json'),
      JSON.stringify({
        name: 'fixture',
        dependencies: { fastify: '^5' }
      })
    );

    await writeFile(path.join(root, 'app.ts'), `
      import Fastify from 'fastify';
      const app = Fastify();
      ${source}
    `);

    return await new FastifyAdapter().scan(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe('Fastify JSON Schema extraction', () => {
  it('extracts required body properties and constraints', async () => {
    const model = await scan(`
      app.post('/users', {
        schema: {
          body: {
            type: 'object',
            required: ['email'],
            properties: {
              email: {
                type: 'string',
                format: 'email',
                maxLength: 120
              }
            }
          }
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'email',
      in: 'body',
      type: 'string',
      required: true,
      schema: expect.objectContaining({
        format: 'email',
        maxLength: 120
      })
    }));
  });

  it('extracts optional query parameters', async () => {
    const model = await scan(`
      app.get('/users', {
        schema: {
          querystring: {
            type: 'object',
            properties: {
              limit: {
                type: 'integer',
                minimum: 1,
                maximum: 100
              }
            }
          }
        }
      }, async () => []);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'limit',
      in: 'query',
      type: 'integer',
      required: false,
      schema: expect.objectContaining({
        minimum: 1,
        maximum: 100
      })
    }));
  });

  it('enriches existing URL path parameters', async () => {
    const model = await scan(`
      app.get('/users/:id', {
        schema: {
          params: {
            type: 'object',
            properties: {
              id: { type: 'integer', minimum: 1 }
            }
          }
        }
      }, async () => ({}));
    `);

    const params = model.endpoints.find(
      e => e.method === 'GET'
    )?.params ?? [];

    expect(params).toHaveLength(1);
    expect(params[0]).toMatchObject({
      name: 'id',
      in: 'path',
      type: 'integer',
      required: true
    });
  });

  it('supports route object declarations', async () => {
    const model = await scan(`
      app.route({
        method: 'GET',
        url: '/users',
        schema: {
          headers: {
            type: 'object',
            required: ['x-api-key'],
            properties: {
              'x-api-key': { type: 'string' }
            }
          }
        },
        handler: async () => []
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'x-api-key',
      in: 'header',
      type: 'string',
      required: true
    }));
  });

  it('merges schema and handler evidence without duplicates', async () => {
    const model = await scan(`
      app.post('/users', {
        schema: {
          body: {
            type: 'object',
            required: ['email'],
            properties: {
              email: { type: 'string' }
            }
          }
        }
      }, async req => req.body.email);
    `);

    const params = model.endpoints.find(
      e => e.method === 'POST'
    )?.params ?? [];

    expect(params).toHaveLength(1);
    expect(params[0]).toMatchObject({
      name: 'email',
      required: true,
      type: 'string'
    });
  });

  it('does not invent fields from dynamic schemas', async () => {
    const model = await scan(`
      app.post('/users', {
        schema: getSchema()
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });
});

describe('Fastify declared schema resolution', () => {
  it('resolves a separately declared constant schema', async () => {
    const model = await scan(`
      const userSchema = {
        body: {
          type: 'object',
          required: ['email'],
          properties: {
            email: { type: 'string', format: 'email' }
          }
        }
      };

      app.post('/users', {
        schema: userSchema
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'email',
      in: 'body',
      type: 'string',
      required: true
    }));
  });

  it('resolves a separately declared body schema', async () => {
    const model = await scan(`
      const bodySchema = {
        type: 'object',
        properties: {
          age: { type: 'integer', minimum: 18 }
        }
      };

      app.post('/users', {
        schema: { body: bodySchema }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'age',
      in: 'body',
      type: 'integer'
    }));
  });

  it('does not trust a mutated constant schema', async () => {
    const model = await scan(`
      const userSchema = {
        body: {
          type: 'object',
          properties: {
            email: { type: 'string' }
          }
        }
      };

      delete userSchema.body.properties.email;

      app.post('/users', {
        schema: userSchema
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });

  it('does not guess fields hidden by a spread', async () => {
    const model = await scan(`
      app.post('/users', {
        schema: {
          body: {
            type: 'object',
            properties: {
              email: { type: 'string' },
              ...unknownProperties
            }
          }
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });

  it('does not resolve a schema used before initialization', async () => {
    const model = await scan(`
      app.post('/users', {
        schema: userSchema
      }, async () => ({}));

      const userSchema = {
        body: {
          type: 'object',
          properties: {
            email: { type: 'string' }
          }
        }
      };
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });
});

describe('Fastify TypeBox schema extraction', () => {
  it('extracts TypeBox body properties', async () => {
    const model = await scan(`
      import { Type } from '@sinclair/typebox';

      app.post('/users', {
        schema: {
          body: Type.Object({
            email: Type.String({ format: 'email' }),
            age: Type.Integer({ minimum: 18 }),
            active: Type.Boolean()
          })
        }
      }, async () => ({}));
    `);

    const params = model.endpoints.find(
      e => e.method === 'POST'
    )?.params ?? [];

    expect(params).toHaveLength(3);

    expect(params).toContainEqual(expect.objectContaining({
      name: 'email',
      type: 'string',
      required: true,
      schema: expect.objectContaining({
        format: 'email'
      })
    }));

    expect(params).toContainEqual(expect.objectContaining({
      name: 'age',
      type: 'integer',
      required: true,
      schema: expect.objectContaining({
        minimum: 18
      })
    }));
  });

  it('recognizes optional TypeBox properties', async () => {
    const model = await scan(`
      import { Type } from '@fastify/type-provider-typebox';

      app.get('/users', {
        schema: {
          querystring: Type.Object({
            page: Type.Integer(),
            search: Type.Optional(Type.String())
          })
        }
      }, async () => []);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'search',
      in: 'query',
      required: false,
      type: 'string'
    }));
  });

  it('supports aliased TypeBox imports', async () => {
    const model = await scan(`
      import { Type as T } from '@sinclair/typebox';

      app.post('/users', {
        schema: {
          body: T.Object({
            name: T.String({ minLength: 2 })
          })
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'name',
      in: 'body',
      type: 'string'
    }));
  });

  it('does not trust unrelated objects named Type', async () => {
    const model = await scan(`
      const Type = customValidator;

      app.post('/users', {
        schema: {
          body: Type.Object({
            email: Type.String()
          })
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });

  it('does not treat type-only imports as runtime evidence', async () => {
    const model = await scan(`
      import type { Type } from '@sinclair/typebox';

      app.post('/users', {
        schema: {
          body: Type.Object({
            email: Type.String()
          })
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });

  it('does not invent properties from dynamic TypeBox objects', async () => {
    const model = await scan(`
      import { Type } from '@sinclair/typebox';

      app.post('/users', {
        schema: {
          body: Type.Object(getProperties())
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });
});

describe('Fastify Zod schema extraction', () => {
  it('extracts Zod string validation constraints', async () => {
    const model = await scan(`
      import { z } from 'zod';

      app.post('/users', {
        schema: {
          body: z.object({
            email: z.string().email(),
            username: z.string().min(3).max(30)
          })
        }
      }, async () => ({}));
    `);

    const params = model.endpoints.find(
      e => e.method === 'POST'
    )?.params ?? [];

    expect(params).toContainEqual(expect.objectContaining({
      name: 'email',
      type: 'string',
      required: true,
      schema: expect.objectContaining({
        format: 'email'
      })
    }));

    expect(params).toContainEqual(expect.objectContaining({
      name: 'username',
      type: 'string',
      schema: expect.objectContaining({
        minLength: 3,
        maxLength: 30
      })
    }));
  });

  it('extracts optional integer query parameters', async () => {
    const model = await scan(`
      import { z } from 'zod';

      app.get('/users', {
        schema: {
          querystring: z.object({
            page: z.number().int().min(1).max(100).optional()
          })
        }
      }, async () => []);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'page',
      in: 'query',
      type: 'integer',
      required: false,
      schema: expect.objectContaining({
        minimum: 1,
        maximum: 100
      })
    }));
  });

  it('supports aliased Zod imports', async () => {
    const model = await scan(`
      import { z as validator } from 'zod';

      app.post('/users', {
        schema: {
          body: validator.object({
            active: validator.boolean()
          })
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'active',
      type: 'boolean',
      required: true
    }));
  });

  it('does not trust unrelated objects named z', async () => {
    const model = await scan(`
      const z = customValidator;

      app.post('/users', {
        schema: {
          body: z.object({
            email: z.string()
          })
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });

  it('does not guess dynamic validation constraints', async () => {
    const model = await scan(`
      import { z } from 'zod';

      app.post('/users', {
        schema: {
          body: z.object({
            username: z.string().min(getMinimum())
          })
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });

  it('does not guess arbitrary transformations', async () => {
    const model = await scan(`
      import { z } from 'zod';

      app.post('/users', {
        schema: {
          body: z.object({
            value: z.string().transform(customTransform)
          })
        }
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toEqual([]);
  });
});

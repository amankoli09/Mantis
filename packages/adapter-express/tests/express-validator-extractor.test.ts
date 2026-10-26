import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../src/scanner.js';
import { boundaryValueGenerator, type RunnerConfig } from '@mantis/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturePath = path.resolve(__dirname, '../../../fixtures/express-validator-basic/app');

describe('M4-05: express-validator Extraction', () => {
  it('extracts express-validator chain constraints from middleware arrays', async () => {
    const model = await scanProject(fixturePath);
    const postSignup = model.endpoints.find((e) => e.id === 'POST /signup');
    expect(postSignup).toBeDefined();

    // 1. Required email
    const emailParam = postSignup?.params.find((p) => p.name === 'email' && p.in === 'body');
    expect(emailParam).toBeDefined();
    expect(emailParam?.type).toBe('string');
    expect(emailParam?.required).toBe(true);
    expect(emailParam?.schema?.format).toBe('email');

    // 2. Password length
    const passwordParam = postSignup?.params.find((p) => p.name === 'password' && p.in === 'body');
    expect(passwordParam).toBeDefined();
    expect(passwordParam?.required).toBe(true);
    expect(passwordParam?.schema?.minLength).toBe(8);
    expect(passwordParam?.schema?.maxLength).toBe(64);

    // 3. Role enum
    const roleParam = postSignup?.params.find((p) => p.name === 'role' && p.in === 'body');
    expect(roleParam).toBeDefined();
    expect(roleParam?.required).toBe(true);
    expect(roleParam?.schema?.enum).toEqual(['admin', 'member']);

    // 4. Age optional int
    const ageParam = postSignup?.params.find((p) => p.name === 'age' && p.in === 'body');
    expect(ageParam).toBeDefined();
    expect(ageParam?.required).toBe(false);
    expect(ageParam?.type).toBe('integer');
    expect(ageParam?.schema?.minimum).toBe(18);
    expect(ageParam?.schema?.maximum).toBe(120);

    // 5. RequestBody definition
    expect(postSignup?.requestBody).toBeDefined();
    expect(postSignup?.requestBody?.contentType).toBe('application/json');
    const bodySchema = postSignup?.requestBody?.schema as Record<string, unknown> | undefined;
    expect(bodySchema?.type).toBe('object');
    expect((bodySchema?.required as string[] | undefined)).toContain('email');
    expect((bodySchema?.required as string[] | undefined)).toContain('password');
    expect((bodySchema?.required as string[] | undefined)).not.toContain('age');

    // 6. Test planner generates boundary test cases from express-validator constraints
    const cases = boundaryValueGenerator.generate(postSignup!, {
      baseUrl: 'http://localhost',
      allowedEffects: ['read', 'write'],
    } as unknown as RunnerConfig);
    expect(cases.length).toBeGreaterThan(0);
    const enumViolation = cases.find((c) => c.description.includes('enum options'));
    expect(enumViolation).toBeDefined();
    expect(enumViolation?.field).toBe('role');
  });

  it('extracts param and query constraints from separate middleware arguments', async () => {
    const model = await scanProject(fixturePath);
    const getItem = model.endpoints.find((e) => e.id === 'GET /items/:id');
    expect(getItem).toBeDefined();

    // 1. Path param id
    const idParam = getItem?.params.find((p) => p.name === 'id' && p.in === 'path');
    expect(idParam).toBeDefined();
    expect(idParam?.type).toBe('integer');
    expect(idParam?.required).toBe(true);
    expect(idParam?.schema?.minimum).toBe(1);

    // 2. Query param search
    const searchParam = getItem?.params.find((p) => p.name === 'search' && p.in === 'query');
    expect(searchParam).toBeDefined();
    expect(searchParam?.type).toBe('string');
    expect(searchParam?.required).toBe(false);
    expect(searchParam?.schema?.minLength).toBe(2);

    // 3. Custom validator produces unknown
    const customSort = getItem?.params.find((p) => p.name === 'customSort' && p.in === 'query');
    expect(customSort).toBeDefined();
    expect(customSort?.type).toBe('unknown');
    expect(customSort?.schema?.['x-unsupported-reason']).toBe('custom-validator');
  });
});

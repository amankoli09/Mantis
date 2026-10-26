import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../src/scanner.js';
import { boundaryValueGenerator, type RunnerConfig } from '@mantis/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturePath = path.resolve(__dirname, '../../../fixtures/joi-basic/app');

describe('M4-05: Joi Schema Extraction', () => {
  it('extracts Joi schema constraints from middleware wrappers', async () => {
    const model = await scanProject(fixturePath);
    const postUser = model.endpoints.find((e) => e.id === 'POST /users');
    expect(postUser).toBeDefined();

    // 1. Required email
    const emailParam = postUser?.params.find((p) => p.name === 'email' && p.in === 'body');
    expect(emailParam).toBeDefined();
    expect(emailParam?.type).toBe('string');
    expect(emailParam?.required).toBe(true);
    expect(emailParam?.schema?.format).toBe('email');

    // 2. Age min/max/default
    const ageParam = postUser?.params.find((p) => p.name === 'age' && p.in === 'body');
    expect(ageParam).toBeDefined();
    expect(ageParam?.type).toBe('number');
    expect(ageParam?.schema?.minimum).toBe(18);
    expect(ageParam?.schema?.maximum).toBe(120);
    expect(ageParam?.schema?.default).toBe(25);

    // 3. Role enum valid('admin', 'member')
    const roleParam = postUser?.params.find((p) => p.name === 'role' && p.in === 'body');
    expect(roleParam).toBeDefined();
    expect(roleParam?.required).toBe(true);
    expect(roleParam?.schema?.enum).toEqual(['admin', 'member']);

    // 4. Bio optional min/max
    const bioParam = postUser?.params.find((p) => p.name === 'bio' && p.in === 'body');
    expect(bioParam).toBeDefined();
    expect(bioParam?.required).toBe(false);
    expect(bioParam?.schema?.minLength).toBe(10);
    expect(bioParam?.schema?.maxLength).toBe(500);

    // 5. Pattern
    const patternParam = postUser?.params.find((p) => p.name === 'patternCode' && p.in === 'body');
    expect(patternParam).toBeDefined();
    expect(patternParam?.schema?.pattern).toBe('^[A-Z]{3}-\\d{3}$');

    // 6. RequestBody definition
    expect(postUser?.requestBody).toBeDefined();
    expect(postUser?.requestBody?.contentType).toBe('application/json');
    const bodySchema = postUser?.requestBody?.schema as Record<string, unknown> | undefined;
    expect(bodySchema?.type).toBe('object');
    expect((bodySchema?.required as string[] | undefined)).toContain('email');
    expect((bodySchema?.required as string[] | undefined)).toContain('role');
    expect((bodySchema?.required as string[] | undefined)).not.toContain('bio');

    // 7. Test planner boundary generator produces test cases from Joi constraints
    const cases = boundaryValueGenerator.generate(postUser!, {
      baseUrl: 'http://localhost',
      allowedEffects: ['read', 'write'],
    } as unknown as RunnerConfig);
    expect(cases.length).toBeGreaterThan(0);
    const enumViolation = cases.find((c) => c.description.includes('enum options'));
    expect(enumViolation).toBeDefined();
    expect(enumViolation?.field).toBe('role');
  });

  it('extracts Joi schema constraints from in-handler schema.validate(req.body)', async () => {
    const model = await scanProject(fixturePath);
    const postAccount = model.endpoints.find((e) => e.id === 'POST /accounts');
    expect(postAccount).toBeDefined();

    const usernameParam = postAccount?.params.find((p) => p.name === 'username' && p.in === 'body');
    expect(usernameParam).toBeDefined();
    expect(usernameParam?.type).toBe('string');
    expect(usernameParam?.required).toBe(true);
    expect(usernameParam?.schema?.minLength).toBe(3);
    expect(usernameParam?.schema?.maxLength).toBe(30);

    const balanceParam = postAccount?.params.find((p) => p.name === 'balance' && p.in === 'body');
    expect(balanceParam).toBeDefined();
    expect(balanceParam?.type).toBe('number');
    expect(balanceParam?.schema?.minimum).toBe(0);

    const isVerifiedParam = postAccount?.params.find((p) => p.name === 'isVerified' && p.in === 'body');
    expect(isVerifiedParam).toBeDefined();
    expect(isVerifiedParam?.type).toBe('boolean');
    expect(isVerifiedParam?.schema?.default).toBe(false);
  });

  it('unsupported Joi constructs produce unknown with reason code', async () => {
    const model = await scanProject(fixturePath);
    const postUnsupported = model.endpoints.find((e) => e.id === 'POST /unsupported');
    expect(postUnsupported).toBeDefined();

    const customField = postUnsupported?.params.find((p) => p.name === 'customField');
    expect(customField).toBeDefined();
    expect(customField?.type).toBe('unknown');
    expect(customField?.schema?.['x-unsupported-reason']).toContain('unsupported-joi-method-custom');
  });
});

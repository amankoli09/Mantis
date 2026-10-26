import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../src/scanner.js';
import { boundaryValueGenerator } from '../../core/src/generators/boundary-values.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturePath = path.resolve(__dirname, '../../../fixtures/ts-typed-handlers/app');

describe('M4-04: Typed handlers become real parameter types', () => {
  it('extracts declared types, enums, optionality, and provenance from generic Request', async () => {
    const model = await scanProject(fixturePath);

    const postUser = model.endpoints.find((e) => e.id === 'POST /users/:id');
    expect(postUser).toBeDefined();

    // 1. Path param id
    const idParam = postUser?.params.find((p) => p.name === 'id' && p.in === 'path');
    expect(idParam).toBeDefined();
    expect(idParam?.required).toBe(true);
    expect(idParam?.provenance?.kind).toBe('declared');
    expect(idParam?.provenance?.filePath).toContain('types.ts');
    expect(idParam?.provenance?.line).toBeGreaterThan(0);

    // 2. Body param email (required)
    const emailParam = postUser?.params.find((p) => p.name === 'email' && p.in === 'body');
    expect(emailParam).toBeDefined();
    expect(emailParam?.required).toBe(true);
    expect(emailParam?.type).toBe('string');
    expect(emailParam?.provenance?.kind).toBe('declared');
    expect(emailParam?.provenance?.filePath).toContain('types.ts');

    // 3. Body param bio (optional in type, even though accessed in code!)
    const bioParam = postUser?.params.find((p) => p.name === 'bio' && p.in === 'body');
    expect(bioParam).toBeDefined();
    expect(bioParam?.required).toBe(false);
    expect(bioParam?.provenance?.kind).toBe('declared');

    // 4. Enum: role
    const roleParam = postUser?.params.find((p) => p.name === 'role' && p.in === 'body');
    expect(roleParam).toBeDefined();
    expect(roleParam?.schema?.enum).toEqual(['admin', 'member']);
    expect(roleParam?.provenance?.kind).toBe('declared');

    // 5. String union: status
    const statusParam = postUser?.params.find((p) => p.name === 'status' && p.in === 'body');
    expect(statusParam).toBeDefined();
    expect(statusParam?.schema?.enum).toEqual(['active', 'suspended', 'pending']);

    // 6. RequestBody definition
    expect(postUser?.requestBody).toBeDefined();
    expect(postUser?.requestBody?.contentType).toBe('application/json');
    expect(postUser?.requestBody?.required).toBe(true);
    const bodySchema = postUser?.requestBody?.schema as Record<string, unknown> | undefined;
    expect(bodySchema?.type).toBe('object');
    expect((bodySchema?.required as string[] | undefined)).toContain('email');
    expect((bodySchema?.required as string[] | undefined)).toContain('role');
    expect((bodySchema?.required as string[] | undefined)).not.toContain('bio');

    // 7. Enum and union values are consumed by generator
    const cases = boundaryValueGenerator.generate(postUser!, {
      baseUrl: 'http://localhost',
      allowedEffects: ['read', 'write'],
      pathParamSamples: { id: '123' },
    } as unknown as import('@mantis/core').RunnerConfig);
    const enumViolation = cases.find((c) => c.description.includes('enum options'));
    expect(enumViolation).toBeDefined();
    expect(enumViolation?.field).toBe('role');
  });

  it('produces MT-T001 diagnostic when accessed field disagrees with declared type', async () => {
    const model = await scanProject(fixturePath);

    const disagreementDiag = model.diagnostics.find(
      (d) => d.code === 'MT-T001' && d.message.includes('unauthorizedSecretField')
    );
    expect(disagreementDiag).toBeDefined();
    expect(disagreementDiag?.severity).toBe('warning');
  });

  it('produces MT-T002 diagnostic for unsupported complex types without throwing', async () => {
    const model = await scanProject(fixturePath);

    const unsupportedDiag = model.diagnostics.find((d) => d.code === 'MT-T002');
    expect(unsupportedDiag).toBeDefined();
    expect(unsupportedDiag?.severity).toBe('info');
  });

  it('extracts declared fields from type cast (req.body as PartialItem)', async () => {
    const model = await scanProject(fixturePath);

    const castEndpoint = model.endpoints.find((e) => e.id === 'PATCH /items/cast');
    expect(castEndpoint).toBeDefined();

    // Partial makes all properties optional
    const titleParam = castEndpoint?.params.find((p) => p.name === 'title' && p.in === 'body');
    expect(titleParam).toBeDefined();
    expect(titleParam?.required).toBe(false);
  });

  it('supports utility types Pick and Omit', async () => {
    const model = await scanProject(fixturePath);

    const pickedEp = model.endpoints.find((e) => e.id === 'POST /items/picked');
    expect(pickedEp).toBeDefined();
    const pickedNames = (pickedEp?.params ?? []).filter((p) => p.in === 'body').map((p) => p.name);
    expect(pickedNames).toContain('title');
    expect(pickedNames).not.toContain('id');
    expect(pickedNames).not.toContain('count');

    const omittedEp = model.endpoints.find((e) => e.id === 'POST /items/omitted');
    expect(omittedEp).toBeDefined();
    const omittedNames = (omittedEp?.params ?? []).filter((p) => p.in === 'body').map((p) => p.name);
    expect(omittedNames).not.toContain('id');
    expect(omittedNames).toContain('title');
    expect(omittedNames).toContain('count');
  });
});

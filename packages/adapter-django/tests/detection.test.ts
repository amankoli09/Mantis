import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DjangoAdapter } from '../src/index.js';

const fixture = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/django/detection');
describe('Django detection', () => {
  it('detects dependencies and project entrypoint hints', async () => {
    expect(await new DjangoAdapter().detect(fixture)).toBe(true);
  });
});

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GoAdapter } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.resolve(here, '../../../fixtures/go');

describe('Go adapter detection', () => {
  it('detects a source-only net/http module', async () => {
    await expect(new GoAdapter().detect(path.join(fixtures, 'detection-net-http'))).resolves.toBe(true);
  });
  it('does not count test-only or vendor routes', async () => {
    await expect(new GoAdapter().detect(path.join(fixtures, 'detection-ignore'))).resolves.toBe(false);
  });
});

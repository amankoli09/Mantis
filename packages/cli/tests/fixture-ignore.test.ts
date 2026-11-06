import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

describe('fixture ignore rules', () => {
  it.each([
    'fixtures/legacy-session/.mantis/sessions/legacy-session-v1.json',
    'fixtures/legacy-session/.mantis/pins/pin-legacy-users-1234.json',
    'fixtures/a/b/.mantis/sessions/example.json',
  ])('does not ignore fixture path %s', (file) => {
    const result = spawnSync('git', ['check-ignore', '--no-index', '-q', file], { cwd: root });
    expect(result.status).toBe(1);
  });

  it('continues to ignore normal runtime sessions', () => {
    const result = spawnSync('git', ['check-ignore', '--no-index', '-q', '.mantis/sessions/example.json'], { cwd: root });
    expect(result.status).toBe(0);
  });
});

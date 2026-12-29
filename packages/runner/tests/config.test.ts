import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadConfig, validateConfig } from '../src/config.js';
import { getRunnerConfigJsonSchema } from '@mantis/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const COMMITTED_SCHEMA_PATH = path.resolve(__dirname, '../config.schema.json');

describe('Runner Config Loader & Validator', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-config-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('validates a valid minimal config with default values', () => {
    const config = validateConfig({
      baseUrl: 'http://localhost:3000',
    });

    expect(config.baseUrl).toBe('http://localhost:3000');
    expect(config.allowedEffects).toEqual(['read']);
    expect(config.skip).toEqual([]);
    expect(config.pathParamSamples).toEqual({});
    expect(config.allowRemote).toBe(false);
    expect(config.followRedirects).toBe(false);
    expect(config.limits.timeoutMs).toBe(5000);
    expect(config.limits.maxResponseBytes).toBe(1024 * 1024);
    expect(config.limits.maxRequests).toBe(50);
    expect(config.limits.concurrency).toBe(5);
    expect(config.limits.retries).toBe(0);
  });

  it('provides friendly error messages when required keys are missing or invalid', () => {
    expect(() => validateConfig({})).toThrowError(/baseUrl/);
    expect(() => validateConfig({ baseUrl: 'invalid-url' })).toThrowError(/valid URL/i);
    expect(() => validateConfig({
      baseUrl: 'http://localhost:3000',
      allowedEffects: ['invalidEffect'],
    })).toThrowError(/allowedEffects/);
  });

  it('loads valid configuration file from disk', async () => {
    const configPath = path.join(tempDir, 'mantis.config.json');
    await fs.writeFile(
      configPath,
      JSON.stringify({
        baseUrl: 'http://localhost:8080',
        allowedEffects: ['read', 'write'],
        skip: ['DELETE /users/:id'],
        pathParamSamples: { id: '42' },
        limits: {
          timeoutMs: 3000,
          maxRequests: 20,
        },
      })
    );

    const loaded = await loadConfig(configPath);
    expect(loaded.baseUrl).toBe('http://localhost:8080');
    expect(loaded.allowedEffects).toEqual(['read', 'write']);
    expect(loaded.skip).toEqual(['DELETE /users/:id']);
    expect(loaded.pathParamSamples).toEqual({ id: '42' });
    expect(loaded.limits.timeoutMs).toBe(3000);
    expect(loaded.limits.maxRequests).toBe(20);
    expect(loaded.limits.concurrency).toBe(5); // default preserved
  });

  it('resolves auth token from environment variable', async () => {
    const configPath = path.join(tempDir, 'mantis.config.json');
    await fs.writeFile(
      configPath,
      JSON.stringify({
        baseUrl: 'http://localhost:3000',
        auth: {
          header: 'Authorization',
          envVar: 'MY_TEST_TOKEN',
        },
      })
    );

    const loaded = await loadConfig(configPath, { MY_TEST_TOKEN: 'Bearer secret-123' });
    expect(loaded.auth?.value).toBe('Bearer secret-123');
  });

  it('throws friendly error when auth envVar is missing from environment', async () => {
    const configPath = path.join(tempDir, 'mantis.config.json');
    await fs.writeFile(
      configPath,
      JSON.stringify({
        baseUrl: 'http://localhost:3000',
        auth: {
          envVar: 'NON_EXISTENT_VAR',
        },
      })
    );

    await expect(loadConfig(configPath, {})).rejects.toThrowError(/NON_EXISTENT_VAR/);
  });

  it('throws friendly error when config file contains invalid JSON', async () => {
    const configPath = path.join(tempDir, 'mantis.config.json');
    await fs.writeFile(configPath, '{ invalid JSON');

    await expect(loadConfig(configPath)).rejects.toThrowError(/malformed JSON/i);
  });

  it('throws config error when suppression does not have a reason', () => {
    expect(() =>
      validateConfig({
        baseUrl: 'http://localhost:3000',
        suppressions: [
          {
            rule: 'auth-enforced',
          },
        ],
      }),
    ).toThrowError(/Suppression reason is required/i);
  });

  it('parses the server auto-start block and applies defaults for omitted fields', () => {
    const config = validateConfig({
      baseUrl: 'http://localhost:3000',
      server: {
        command: 'npm run start',
        readyPath: '/health',
      },
    });

    expect(config.server?.command).toBe('npm run start');
    expect(config.server?.readyPath).toBe('/health');
    expect(config.server?.autoStart).toBe(true);
    expect(config.server?.timeoutMs).toBe(15000);
    expect(config.server?.env).toBeUndefined();
  });

  it('rejects unknown keys inside the server block with a suggestion', () => {
    expect(() =>
      validateConfig({
        baseUrl: 'http://localhost:3000',
        server: { autoStar: false },
      }),
    ).toThrowError(/did you mean "autoStart"/i);
  });

  it('parses per-endpoint bodyOverrides and rejects non-object override values', () => {
    const config = validateConfig({
      baseUrl: 'http://localhost:3000',
      bodyOverrides: {
        'POST /api/users': { email: 'user@example.com', age: 21 },
      },
    });

    expect(config.bodyOverrides?.['POST /api/users']).toEqual({
      email: 'user@example.com',
      age: 21,
    });

    expect(() =>
      validateConfig({
        baseUrl: 'http://localhost:3000',
        bodyOverrides: { 'POST /api/users': 'not-an-object' },
      }),
    ).toThrowError();
  });

  it('fails loudly when suppression has expired', () => {
    expect(() =>
      validateConfig({
        baseUrl: 'http://localhost:3000',
        suppressions: [
          {
            rule: 'auth-enforced',
            reason: 'Temporary exemption during refactor',
            expires: '2020-01-01',
          },
        ],
      }),
    ).toThrowError(/Expired suppression\(s\) detected/i);
  });

  it('parses valid suppressions with reasons and future expiration dates', () => {
    const config = validateConfig({
      baseUrl: 'http://localhost:3000',
      suppressions: [
        {
          rule: 'auth-enforced',
          endpoint: 'GET /api/legacy',
          reason: 'Legacy endpoint scheduled for deprecation',
          expires: '2099-12-31',
        },
      ],
      public: [
        {
          endpoint: 'GET /health',
          reason: 'Public monitoring health check',
        },
      ],
    });

    expect(config.suppressions?.length).toBe(1);
    expect(config.suppressions?.[0].reason).toBe('Legacy endpoint scheduled for deprecation');
    expect(config.public?.length).toBe(1);
  });
});

describe('config.schema.json drift detection', () => {
  it('committed config.schema.json matches a fresh generation from RunnerConfigSchema (run gen:schema if this fails)', async () => {
    const committed = await fs.readFile(COMMITTED_SCHEMA_PATH, 'utf-8');
    const fresh = JSON.stringify(getRunnerConfigJsonSchema(), null, 2) + '\n';
    expect(
      committed,
      'config.schema.json has drifted from RunnerConfigSchema. Run: pnpm --filter @mantis/runner gen:schema',
    ).toBe(fresh);
  });

  it('committed config.schema.json is valid JSON and contains RunnerConfig definition', async () => {
    const content = await fs.readFile(COMMITTED_SCHEMA_PATH, 'utf-8');
    const schema = JSON.parse(content) as Record<string, unknown>;
    expect(schema).toHaveProperty('definitions');
    const defs = schema.definitions as Record<string, unknown>;
    expect(defs).toHaveProperty('RunnerConfig');
  });
});

describe('mantis.config.json with $schema key and strict validation', () => {
  it('validates a config containing EVERY documented key from Step 1', () => {
    const fullConfig = {
      $schema:
        'https://raw.githubusercontent.com/amankoli09/Mantis/main/packages/runner/config.schema.json',
      baseUrl: 'http://127.0.0.1:3000',
      auth: {
        header: 'Authorization',
        value: 'token-xyz',
        envVar: 'MANTIS_AUTH_TOKEN',
      },
      skip: ['DELETE /users/:id', '/admin/*'],
      allowedEffects: ['read', 'write', 'destructive'],
      pathParamSamples: {
        id: '1',
        slug: 'welcome',
      },
      limits: {
        timeoutMs: 5000,
        maxResponseBytes: 1048576,
        maxRequests: 50,
        concurrency: 5,
        retries: 0,
      },
      allowRemote: false,
      followRedirects: false,
      probePaths: ['/metrics', '/health', '/admin'],
      suppressions: [
        {
          rule: 'auth-enforced',
          endpoint: 'GET /api/legacy',
          fingerprint: 'fp-123',
          reason: 'Legacy exemption',
          expires: '2099-12-31',
        },
      ],
      public: [
        'GET /health',
        {
          endpoint: 'POST /auth/login',
          reason: 'Public user authentication',
        },
      ],
    };

    const validated = validateConfig(fullConfig);
    expect(validated.baseUrl).toBe('http://127.0.0.1:3000');
    expect(validated.$schema).toContain('config.schema.json');
    expect(validated.auth?.header).toBe('Authorization');
    expect(validated.allowedEffects).toEqual(['read', 'write', 'destructive']);
    expect(validated.limits.concurrency).toBe(5);
    expect(validated.probePaths).toHaveLength(3);
    expect(validated.suppressions).toHaveLength(1);
    expect(validated.public).toHaveLength(2);
  });

  it('passes the exact starter output of mantis init', () => {
    const initOutput = {
      $schema:
        'https://raw.githubusercontent.com/amankoli09/Mantis/main/packages/runner/config.schema.json',
      baseUrl: 'http://127.0.0.1:3000',
      allowedEffects: ['read'],
      limits: {
        timeoutMs: 5000,
        maxResponseBytes: 1048576,
        maxRequests: 50,
        concurrency: 5,
        retries: 0,
      },
    };

    const validated = validateConfig(initOutput);
    expect(validated.baseUrl).toBe('http://127.0.0.1:3000');
    expect(validated.$schema).toContain('config.schema.json');
    expect(validated.allowedEffects).toEqual(['read']);
    expect(validated.limits.timeoutMs).toBe(5000);
  });

  it('rejects a typo at the root with clear error naming the key and closest match', () => {
    expect(() =>
      validateConfig({
        baseUrl: 'http://127.0.0.1:3000',
        allowDestructve: true,
      }),
    ).toThrowError(/root: Unrecognized key "allowDestructve" \(did you mean "allowedEffects"\?\)/);

    expect(() =>
      validateConfig({
        baseUrl: 'http://127.0.0.1:3000',
        allowRemte: true,
      }),
    ).toThrowError(/root: Unrecognized key "allowRemte" \(did you mean "allowRemote"\?\)/);
  });

  it('rejects a typo inside nested limits with clear error naming the key and closest match', () => {
    expect(() =>
      validateConfig({
        baseUrl: 'http://127.0.0.1:3000',
        limits: {
          concurreny: 5,
        },
      }),
    ).toThrowError(/limits: Unrecognized key "concurreny" \(did you mean "concurrency"\?\)/);
  });

  it('rejects a typo inside nested auth with clear error naming the key', () => {
    expect(() =>
      validateConfig({
        baseUrl: 'http://127.0.0.1:3000',
        auth: {
          headr: 'X-API-Key',
        },
      }),
    ).toThrowError(/auth: Unrecognized key "headr" \(did you mean "header"\?\)/);
  });

  it('loadConfig accepts mantis init output file without error', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-schema-test-'));
    const configPath = path.join(tempDir, 'mantis.config.json');
    const initOutput = {
      $schema:
        'https://raw.githubusercontent.com/amankoli09/Mantis/main/packages/runner/config.schema.json',
      baseUrl: 'http://127.0.0.1:3000',
      allowedEffects: ['read'],
      skip: [],
      pathParamSamples: { id: '1', userId: '1' },
      limits: {
        timeoutMs: 5000,
        maxResponseBytes: 1048576,
        maxRequests: 50,
        concurrency: 5,
        retries: 0,
      },
      allowRemote: false,
      followRedirects: false,
    };
    try {
      await fs.writeFile(configPath, JSON.stringify(initOutput, null, 2));
      const config = await loadConfig(configPath);
      expect(config.baseUrl).toBe('http://127.0.0.1:3000');
      expect(config.$schema).toContain('config.schema.json');
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});

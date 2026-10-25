import { describe, it, expect } from 'vitest';
import {
  buildDebugBundle,
  PathAnonymizer,
  FieldAnonymizer,
  sanitizeFilePath,
  formatBundleMarkdown,
  formatBundleJson,
  type ApiModel,
} from '../src/index.js';

describe('Debug Bundle Core Engine', () => {
  const syntheticModel: ApiModel = {
    modelVersion: '1.2.0',
    project: {
      framework: 'express',
      language: 'javascript',
      root: '/Users/secretuser/repos/proprietary-app',
      name: 'proprietary-app',
    },
    endpoints: [
      {
        id: 'GET /api/v1/users/:userId/profile',
        method: 'GET',
        path: '/api/v1/users/:userId/profile',
        params: [
          { name: 'userId', in: 'path', required: true, provenance: { kind: 'literal', filePath: '/Users/secretuser/repos/proprietary-app/routes/user.js', line: 12 } },
          { name: 'includePrivateEmail', in: 'query', required: false },
          { name: 'internalSecretToken', in: 'body', required: false },
        ],
        effect: 'read',
        auth: { type: 'bearer' },
        confidence: 'confirmed',
        provenance: { kind: 'literal', filePath: '/Users/secretuser/repos/proprietary-app/routes/user.js', line: 42 },
        responses: [],
        middleware: [],
      },
      {
        id: 'POST /api/v1/checkout/card',
        method: 'POST',
        path: '/api/v1/checkout/card',
        params: [
          { name: 'creditCardNumber', in: 'body', required: true },
          { name: 'cvv', in: 'body', required: true },
        ],
        effect: 'write',
        auth: { type: 'unknown' },
        confidence: 'uncertain',
        confidenceReason: 'MT-R003',
        provenance: { kind: 'literal', filePath: '/Users/secretuser/repos/proprietary-app/routes/pay.js', line: 104 },
        responses: [],
        middleware: [],
      },
    ],
    diagnostics: [
      {
        code: 'MT-R002',
        severity: 'warning',
        message: 'Could not resolve router mount',
        file: '/Users/secretuser/repos/proprietary-app/routes/pay.js',
        line: 15,
      },
    ],
  };

  it('builds a clean debug bundle without source code or raw file paths', () => {
    const rawConfig = {
      baseUrl: 'http://localhost:3000',
      auth: {
        header: 'Authorization',
        value: 'Bearer ghp_SUPER_SECRET_TOKEN_12345',
      },
      secretApiKey: 'sk_live_CONFIDENTIAL_KEY_99999',
    };

    const bundle = buildDebugBundle(syntheticModel, {
      rawConfig,
      projectRoot: '/Users/secretuser/repos/proprietary-app',
      projectDependencies: { express: '^4.18.2' },
    });

    const json = formatBundleJson(bundle);
    const markdown = formatBundleMarkdown(bundle);

    // 1. Zero leaked secrets or tokens
    expect(json).not.toContain('ghp_SUPER_SECRET_TOKEN_12345');
    expect(json).not.toContain('sk_live_CONFIDENTIAL_KEY_99999');
    expect(markdown).not.toContain('ghp_SUPER_SECRET_TOKEN_12345');
    expect(markdown).not.toContain('sk_live_CONFIDENTIAL_KEY_99999');

    // 2. Zero raw source code or absolute home directories
    expect(json).not.toContain('/Users/secretuser');
    expect(markdown).not.toContain('/Users/secretuser');
    expect(json).not.toContain('proprietary-app/routes/user.js');

    // 3. Metadata preserved
    expect(bundle.endpoints).toHaveLength(2);
    expect(bundle.endpoints[0].method).toBe('GET');
    expect(bundle.endpoints[0].paramCount.path).toBe(1);
    expect(bundle.endpoints[0].paramCount.query).toBe(1);
    expect(bundle.endpoints[0].paramCount.body).toBe(1);

    // 4. Config strictly redacted
    expect(bundle.redactedConfig?.secretApiKey).toBe('[REDACTED]');
    expect((bundle.redactedConfig?.auth as Record<string, unknown>)?.value).toBe('[REDACTED]');
  });

  it('anonymizes route paths and field names when anonymize: true', () => {
    const pathAnon = new PathAnonymizer();
    const anon1 = pathAnon.anonymizePath('/api/v1/users/:userId/profile');
    const anon2 = pathAnon.anonymizePath('/api/v1/checkout/card');

    expect(anon1).toBe('/seg1/seg2/seg3/:seg1/seg4');
    expect(anon2).toBe('/seg1/seg2/seg5/seg6');

    const fieldAnon = new FieldAnonymizer();
    expect(fieldAnon.anonymizeField('creditCardNumber')).toBe('field1');
    expect(fieldAnon.anonymizeField('cvv')).toBe('field2');
    expect(fieldAnon.anonymizeField('creditCardNumber')).toBe('field1'); // deterministic

    const bundle = buildDebugBundle(syntheticModel, {
      anonymize: true,
      projectRoot: '/Users/secretuser/repos/proprietary-app',
    });

    const json = formatBundleJson(bundle);
    expect(json).not.toContain('/api/v1/users');
    expect(json).not.toContain('checkout');
    expect(bundle.endpoints[0].path).toMatch(/^\/seg/);
    expect(bundle.project.sanitizedProjectName).toBe('anonymized-project');
  });

  it('omits finding excerpt by default, and sanitizes excerpt when explicitly requested', () => {
    // Default: no excerpt
    const defaultBundle = buildDebugBundle(syntheticModel);
    expect(defaultBundle.findingExcerpt).toBeUndefined();

    // Opt-in excerpt
    const bundleWithExcerpt = buildDebugBundle(syntheticModel, {
      findingExcerpt: {
        ruleId: 'MT-001',
        severity: 'error',
        message: 'Crash on POST /api/v1/checkout/card',
        endpointId: 'POST /api/v1/checkout/card',
        sanitizedRequest: {
          method: 'POST',
          url: 'http://localhost:3000/api/v1/checkout/card',
          headers: {
            'content-type': 'application/json',
            authorization: '[REDACTED]',
          },
          body: { amount: 100 },
        },
        sanitizedResponse: {
          status: 500,
          headers: {
            'content-type': 'text/html',
          },
          body: 'Internal Server Error',
        },
      },
    });

    expect(bundleWithExcerpt.findingExcerpt).toBeDefined();
    expect(bundleWithExcerpt.findingExcerpt?.sanitizedRequest?.headers.authorization).toBe('[REDACTED]');

    const md = formatBundleMarkdown(bundleWithExcerpt);
    expect(md).toContain('Finding Excerpt');
    expect(md).toContain('Internal Server Error');
  });

  it('sanitizeFilePath scrubs local username roots', () => {
    expect(sanitizeFilePath('/Users/nishi/Mantis/packages/cli/src/index.ts', '/Users/nishi/Mantis')).toBe(
      'packages/cli/src/index.ts'
    );
    expect(sanitizeFilePath('/home/ubuntu/app/server.js', '/home/ubuntu/app')).toBe('server.js');
    expect(sanitizeFilePath('/Users/someone/secret/app.js')).toBe('workspace/secret/app.js');
  });

  it('sanitizes absolute local paths embedded in diagnostic messages', () => {
    const modelWithEmbeddedPathDiag: ApiModel = {
      ...syntheticModel,
      diagnostics: [
        {
          code: 'MT-R002',
          severity: 'warning',
          message: 'Failed to mount router from /Users/secretuser/repos/proprietary-app/routes/admin.js: syntax error',
          file: '/Users/secretuser/repos/proprietary-app/routes/admin.js',
          line: 10,
        },
        {
          code: 'MT-R003',
          severity: 'info',
          message: 'Found dynamic controller in /home/alice/private-code/controller.js',
        },
      ],
    };

    const bundle = buildDebugBundle(modelWithEmbeddedPathDiag, {
      projectRoot: '/Users/secretuser/repos/proprietary-app',
    });

    const json = formatBundleJson(bundle);
    const md = formatBundleMarkdown(bundle);

    // Verify raw absolute directory paths are never present
    expect(json).not.toContain('/Users/secretuser');
    expect(json).not.toContain('/home/alice');
    expect(md).not.toContain('/Users/secretuser');
    expect(md).not.toContain('/home/alice');

    expect(bundle.diagnostics[0].message).toContain('workspace/routes/admin.js');
    expect(bundle.diagnostics[1].message).toContain('workspace/private-code/controller.js');
  });
});

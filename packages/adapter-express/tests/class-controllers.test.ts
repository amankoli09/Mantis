import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateModel, type ApiModel } from '@mantis/core';
import { scanProject } from '../src/index.js';
import { findHandler } from '../src/extract/handler-resolver.js';
import { parseFile } from '../src/parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

describe('M4-06 · Class-Based Controllers and App Factories', () => {
  const fixturePath = path.join(repoRoot, 'fixtures/ts-class-controllers/app');
  const goldenModelPath = path.join(repoRoot, 'fixtures/ts-class-controllers/expected.model.json');
  let originalCwd: string;

  beforeAll(() => {
    originalCwd = process.cwd();
    process.chdir(repoRoot);
  });

  afterAll(() => {
    process.chdir(originalCwd);
  });

  it('scans fixtures/ts-class-controllers/app and strictly matches its golden model', async () => {
    const model = await scanProject(fixturePath);

    const validation = validateModel(model);
    expect(validation.success).toBe(true);

    const expectedGoldenRaw = readFileSync(goldenModelPath, 'utf8');
    const goldenModel = JSON.parse(expectedGoldenRaw) as ApiModel;

    expect(model).toStrictEqual(goldenModel);
  });

  it('findHandler resolves class methods with exact line and file', () => {
    const code = `
      class UserController {
        list(req, res) {
          res.json([]);
        }
      }
      const controller = new UserController();
      router.get('/users', controller.list);
    `;
    const { ast } = parseFile(code, 'app.ts');
    expect(ast).toBeDefined();

    let candidateNode: any;
    let targetScope: any;

    const traverse = require('@babel/traverse').default ?? require('@babel/traverse');
    traverse(ast!, {
      CallExpression(p: any) {
        if (p.node.callee.property?.name === 'get') {
          candidateNode = p.node.arguments[1];
          targetScope = p.scope;
        }
      },
    });

    const res = findHandler(candidateNode, targetScope, ast!, 'app.ts', 'src/app.ts', code);
    expect(res.resolved).toBe(true);
    expect(res.line).toBe(3);
    expect(res.handlerFile).toBe('app.ts');
  });

  it('findHandler resolves bound class methods (controller.method.bind(controller))', () => {
    const code = `
      class UserController {
        getById(req, res) {
          res.json({});
        }
      }
      const controller = new UserController();
      router.get('/users/:id', controller.getById.bind(controller));
    `;
    const { ast } = parseFile(code, 'app.ts');
    expect(ast).toBeDefined();

    let candidateNode: any;
    let targetScope: any;

    const traverse = require('@babel/traverse').default ?? require('@babel/traverse');
    traverse(ast!, {
      CallExpression(p: any) {
        if (p.node.callee.property?.name === 'get') {
          candidateNode = p.node.arguments[1];
          targetScope = p.scope;
        }
      },
    });

    const res = findHandler(candidateNode, targetScope, ast!, 'app.ts', 'src/app.ts', code);
    expect(res.resolved).toBe(true);
    expect(res.line).toBe(3);
    expect(res.handlerFile).toBe('app.ts');
  });

  it('findHandler marks unresolvable DI container calls as needs-runtime', () => {
    const code = `
      router.get('/dynamic', container.get('DynamicHandler'));
    `;
    const { ast } = parseFile(code, 'app.ts');
    expect(ast).toBeDefined();

    let candidateNode: any;
    let targetScope: any;

    const traverse = require('@babel/traverse').default ?? require('@babel/traverse');
    traverse(ast!, {
      CallExpression(p: any) {
        if (p.node.callee.object?.name === 'router' && p.node.callee.property?.name === 'get') {
          candidateNode = p.node.arguments[1];
          targetScope = p.scope;
        }
      },
    });

    const res = findHandler(candidateNode, targetScope, ast!, 'app.ts', 'src/app.ts', code);
    expect(res.resolved).toBe(false);
    expect(res.reason).toBe('needs-runtime');
    expect(res.handlerExprString).toBe("container.get('DynamicHandler')");
  });
});

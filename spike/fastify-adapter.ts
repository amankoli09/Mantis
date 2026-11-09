// Disposable research spike: intentionally supports only the synthetic fixture's shape.
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { validateModel, type FrameworkAdapter } from '../packages/core/src/index.js';
import { parseFile } from '../packages/adapter-express/src/parser.js';

export const fastifySpike: FrameworkAdapter = {
  name: 'fastify-spike',
  async detect(root) {
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
      return typeof pkg.dependencies?.fastify === 'string';
    } catch { return false; }
  },
  async scan(root) {
    const source = await fs.readFile(path.join(root, 'app.js'), 'utf8');
    const parsed = parseFile(source, 'app.js');
    if (!parsed.ast || parsed.diagnostics.length) throw new Error('Unable to parse spike fixture');
    const endpoints = [];
    for (const statement of parsed.ast.program.body) {
      if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'CallExpression') continue;
      const call = statement.expression;
      const callee = call.callee;
      if (callee.type !== 'MemberExpression' || callee.computed || callee.object.type !== 'Identifier' || callee.object.name !== 'fastify' || callee.property.type !== 'Identifier' || !['get', 'post'].includes(callee.property.name)) continue;
      const route = call.arguments[0];
      if (!route || route.type !== 'StringLiteral') throw new Error('Dynamic route paths are outside this spike');
      const method = callee.property.name.toUpperCase();
      endpoints.push({ id: `${method} ${route.value}`, method, path: route.value, provenance: { kind: 'literal', filePath: 'app.js', line: statement.loc?.start.line ?? 1 }, auth: { type: 'unknown' }, effect: 'unknown', params: [], responses: [], middleware: [], confidence: 'confirmed' });
    }
    const validation = validateModel({ modelVersion: '1.2.0', project: { framework: 'fastify', language: 'javascript', root }, endpoints, diagnostics: [] });
    if (!validation.success) throw new Error(JSON.stringify(validation.errors));
    return validation.data;
  },
};

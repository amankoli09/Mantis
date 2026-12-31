import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanProject } from '../src/index.js';

async function scan(code: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-mount-loop-'));
  try {
    await fs.writeFile(path.join(dir, 'app.js'), code);
    return await scanProject(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

describe('literal route table mounts', () => {
  const setup = `const express = require('express');
const app = express();
const users = express.Router();
const books = express.Router();
users.get('/:id', handler);
books.get('/', handler);`;

  it('resolves a single-use literal table without executing the application', async () => {
    const model = await scan(`${setup}\nconst routes = [{ path: '/users', route: users }, { path: '/books', route: books }];
routes.forEach(route => app.use(route.path, route.route));`);
    expect(model.endpoints.map(e => e.id).sort()).toEqual(['GET /books', 'GET /users/:id']);
  });

  it('does not infer mutable or computed route tables', async () => {
    const model = await scan(`${setup}\nconst routes = [{ path: process.env.PREFIX, route: users }];
routes.forEach(route => app.use(route.path, route.route));`);
    expect(model.endpoints.some(e => e.id === 'GET /users/:id')).toBe(false);
  });
});

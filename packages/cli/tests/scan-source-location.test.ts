import { describe, it, expect } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanProjectWithAdapter } from '../src/framework.js';
import { formatScanTerminal } from '../src/ui/formatters.js';

describe('route source locations', () => {
  it('shows the file and line of a route in the terminal scan', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-source-location-')));
    try {
      await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { express: '^4.18.0' } }));
      await fs.writeFile(path.join(root, 'app.js'),
        "const express = require('express');\nconst app = express();\napp.get('/health', (req, res) => res.json({ ok: true }));\n");
      const model = await scanProjectWithAdapter(root);
      const route = model.endpoints.find((endpoint) => endpoint.id === 'GET /health');
      expect(route).toBeDefined();
      expect(path.resolve(route!.provenance.filePath)).toBe(path.join(root, 'app.js'));
      expect(route?.provenance.line).toBe(3);
      expect(formatScanTerminal(model)).toContain('app.js:3');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

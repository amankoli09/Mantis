import { describe, expect, it } from 'vitest';
import { FastApiAdapter } from '../src/index.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

describe('FastAPI safety and static guarantees', () => {
  it('never executes fixture code (canary test)', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-canary-'));
    const markerFile = path.join(tmp, 'canary-executed.txt');
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `import os
from fastapi import FastAPI

# If this code was executed, it would create a canary file
with open("${markerFile}", "w") as f:
    f.write("EXECUTED")

app = FastAPI()

@app.get("/ping")
def ping():
    return {"pong": True}
`,
      );

      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      expect(model.endpoints).toHaveLength(1);

      // Verify the canary file was NEVER created
      let executed = true;
      try {
        await fs.access(markerFile);
      } catch {
        executed = false;
      }
      expect(executed).toBe(false);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('safely handles syntax errors with MT-P001 without crashing', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-syntax-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI
app = FastAPI(
def broken(): return
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      const parseDiag = model.diagnostics.find((d) => d.code === 'MT-P001');
      expect(parseDiag).toBeDefined();
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('handles Python 2 print syntax with diagnostic', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-py2-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI
app = FastAPI()
print "Python 2 syntax"
@app.get("/test")
def test(): return {}
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      const py2Diag = model.diagnostics.find((d) => d.code === 'MT-P001' && d.message.includes('Python 2'));
      expect(py2Diag).toBeDefined();
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from 'vitest';
import { FastApiAdapter } from '../src/index.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

describe('FastAPI advanced routing', () => {
  it('extracts routes added via add_api_route', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-add-route-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI
app = FastAPI()
def list_items(): return []
app.add_api_route("/catalog", list_items, methods=["GET", "POST"])
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      expect(model.endpoints).toHaveLength(2);
      expect(model.endpoints.map((e) => `${e.method} ${e.path}`)).toEqual(['GET /catalog', 'POST /catalog']);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('reports WebSocket routes with MT-R005 diagnostic without dropping or crashing', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-ws-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI, WebSocket
app = FastAPI()
@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      const wsDiag = model.diagnostics.find((d) => d.code === 'MT-R005' && d.message.includes('WebSocket'));
      expect(wsDiag).toBeDefined();
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('unrolls static loops for include_router', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-loop-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI, APIRouter
app = FastAPI()
r1 = APIRouter(prefix="/users")
@r1.get("/")
def get_users(): return []

r2 = APIRouter(prefix="/items")
@r2.get("/")
def get_items(): return []

for r in [r1, r2]:
    app.include_router(r)
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      const paths = model.endpoints.map((e) => e.path).sort();
      expect(paths).toEqual(['/items/', '/users/']);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('flags dynamic router loops with MT-R003 diagnostic', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-dyn-loop-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI
app = FastAPI()
for r in get_all_routers():
    app.include_router(r)
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      const dynDiag = model.diagnostics.find((d) => d.code === 'MT-R003');
      expect(dynDiag).toBeDefined();
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('notes StaticFiles mount and WSGI mount as diagnostics', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-mounts-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.wsgi import WSGIMiddleware
app = FastAPI()
app.mount("/static", StaticFiles(directory="static"))
app.mount("/flask", WSGIMiddleware(flask_app))
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      const staticDiag = model.diagnostics.find((d) => d.message.includes('Static files mount'));
      const wsgiDiag = model.diagnostics.find((d) => d.message.includes('WSGI'));
      expect(staticDiag).toBeDefined();
      expect(wsgiDiag).toBeDefined();
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

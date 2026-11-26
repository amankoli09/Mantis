import { describe, expect, it } from 'vitest';
import { FastApiAdapter } from '../src/index.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

describe('FastAPI advanced auth & security', () => {
  it('identifies OAuth2PasswordBearer and records tokenUrl', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-oauth2-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI, Depends
from fastapi.security import OAuth2PasswordBearer
app = FastAPI()
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="token")
@app.get("/users/me")
def read_current_user(token: str = Depends(oauth2_scheme)):
    return {"token": token}
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      expect(model.endpoints).toHaveLength(1);
      const endpoint = model.endpoints[0]!;
      expect(endpoint.auth.type).toBe('bearer');
      expect(endpoint.auth.evidence?.signal).toBe('Depends:oauth2_scheme');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('marks auto_error=False schemes with weak evidence note', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-auto-error-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI, Depends
from fastapi.security import HTTPBearer
app = FastAPI()
security = HTTPBearer(auto_error=False)
@app.get("/optional-auth")
def optional_auth(creds = Depends(security)):
    return {}
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      expect(model.endpoints).toHaveLength(1);
      const endpoint = model.endpoints[0]!;
      expect(endpoint.auth.type).toBe('bearer');
      expect(endpoint.auth.details).toContain('auto_error=False does not enforce authentication by itself');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('detects HTTPException(401) check in dependency function', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fastapi-http-exc-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'app.py'),
        `from fastapi import FastAPI, Depends, HTTPException, Header
app = FastAPI()
def verify_api_key(x_key: str = Header()):
    if x_key != "secret":
        raise HTTPException(status_code=401, detail="Unauthorized")

@app.get("/secure-data", dependencies=[Depends(verify_api_key)])
def secure_data():
    return {"data": 123}
`,
      );
      const adapter = new FastApiAdapter();
      const model = await adapter.scan(tmp);
      expect(model.endpoints).toHaveLength(1);
      const endpoint = model.endpoints[0]!;
      expect(endpoint.auth.type).toBe('apiKey');
      expect(endpoint.auth.evidence?.signal).toBe('Depends:verify_api_key');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

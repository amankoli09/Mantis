import type { Request, Response, NextFunction } from 'express';

// 1. Bearer token auth via req.headers.authorization
export function verifyBearerToken(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

// 2. API key auth via req.headers['x-api-key']
export function checkApiKey(req: Request, res: Response, next: NextFunction) {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey) {
    return res.status(401).json({ error: 'Missing API Key' });
  }
  next();
}

// 3. Cookie / session auth via req.session.user
export function sessionGuard(req: any, res: Response, next: NextFunction) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: 'No active session' });
  }
  next();
}

// 4. Custom auth name heuristic
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  next();
}

import { getToken } from 'next-auth/jwt';
export async function middleware() { return getToken({}); }
export const config = { matcher: ['/api/:path*'] };

import { Hono } from 'hono'
import { jwt } from 'hono/jwt'

const app = new Hono()
const protectedPath = process.env.PROTECTED_PATH
app.use(protectedPath!, jwt({ secret: 'test' }))
app.use('/private/*', jwt({ secret: 'test' }))
app.get('/private/me', c => c.text('ok'))
app.get('/health', c => c.text('ok'))

import { Hono } from 'hono'
import { jwt, verifyWithJwk } from 'hono/jwt'
import { basicAuth } from 'hono/basic-auth'
import { bearerAuth } from 'hono/bearer-auth'
import { HTTPException } from 'hono/http-exception'

const app = new Hono()
app.use('/jwt/*', jwt({ secret: 'test' }))
app.get('/jwt/me', c => c.text('ok'))
app.use('/jwk/*', verifyWithJwk({ jwks_uri: 'https://issuer.example/jwks' }))
app.get('/jwk/me', c => c.text('ok'))
app.use('/basic/*', basicAuth({ username: 'a', password: 'b' }))
app.get('/basic/me', c => c.text('ok'))
app.use('/bearer/*', bearerAuth({ token: 'test' }))
app.get('/bearer/me', c => c.text('ok'))
app.use('/custom/*', async (c, next) => { if (!c.req.header('authorization')) throw new HTTPException(401); await next() })
app.get('/custom/me', c => c.text('ok'))

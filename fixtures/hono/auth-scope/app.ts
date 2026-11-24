import { Hono } from 'hono'
import { jwt } from 'hono/jwt'
import { bearerAuth } from 'hono/bearer-auth'

const app = new Hono()
app.use('*', jwt({ secret: 'test' }))
app.get('/public', c => c.text('public'))
app.use('/tokens/*', bearerAuth({ token: 'test' }))
app.get('/tokens/:id', c => c.text('token'))
app.get('/late', c => c.text('late'))
app.use('/late', bearerAuth({ token: 'test' }))

const admin = new Hono()
admin.use('/reports/*', bearerAuth({ token: 'test' }))
admin.get('/reports/daily', c => c.text('report'))
app.route('/admin', admin)

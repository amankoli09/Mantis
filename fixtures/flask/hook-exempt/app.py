from flask import Flask, request, abort
app = Flask(__name__)
@app.before_request
def guard():
    if request.endpoint == 'public': return
    if not request.headers.get('Authorization'): abort(401)
@app.get('/public')
def public(): return 'ok'
@app.get('/private')
def private(): return 'ok'

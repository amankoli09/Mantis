from flask import Flask, request, abort
app = Flask(__name__)
def token_required(fn):
    if not request.headers['Authorization']: abort(401)
    return fn
@app.get('/token')
@token_required
def token(): return 'ok'

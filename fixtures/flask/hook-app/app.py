from flask import Flask, request, abort
app = Flask(__name__)
@app.before_request
def guard():
    if not request.headers.get('Authorization'): abort(401)
@app.get('/all')
def all(): return 'ok'

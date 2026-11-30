from flask import Flask, abort
app = Flask(__name__)
@app.before_app_request
def guard(): abort(401)
@app.get('/all')
def all(): return 'ok'

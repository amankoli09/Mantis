from flask import Flask
from flask_httpauth import HTTPTokenAuth
app = Flask(__name__); auth = HTTPTokenAuth()
@app.get('/admin')
@auth.login_required(role='admin')
def admin(): return 'ok'

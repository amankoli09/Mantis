from flask import Flask
from flask_jwt_extended import jwt_required
app = Flask(__name__)
@app.get('/maybe')
@jwt_required(optional=True)
def maybe(): return 'ok'

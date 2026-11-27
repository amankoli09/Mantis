from flask import Flask, request
from jsonschema import validate
app = Flask(__name__)
@app.post('/json')
def json(): return validate(request.json, {'type': 'object'})

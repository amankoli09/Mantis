from flask import Flask, request
from marshmallow import Schema, fields
app = Flask(__name__)
class Pet(Schema): name = fields.Str(required=True)
@app.post('/pets')
def pets(): return Pet().load(request.json)

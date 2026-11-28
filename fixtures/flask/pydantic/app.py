from flask import Flask, request
from pydantic import BaseModel
app = Flask(__name__)
class Pet(BaseModel): name: str
@app.post('/pets')
def pets(): return Pet(**request.json)

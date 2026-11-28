from flask import Flask
from webargs.flaskparser import use_args
app = Flask(__name__)
@app.get('/pets')
@use_args({'limit': 1}, location='query')
def pets(args): return 'ok'

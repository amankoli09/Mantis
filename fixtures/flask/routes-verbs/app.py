from flask import Flask
app = Flask(__name__)
@app.get('/one')
def one(): return 'ok'
@app.post('/one')
def create(): return 'ok'

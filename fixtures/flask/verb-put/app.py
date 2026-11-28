from flask import Flask
app = Flask(__name__)
@app.put('/item')
def update(): return 'ok'

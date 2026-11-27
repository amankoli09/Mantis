from flask import Flask
app = Flask(__name__)
@app.get('/canary')
def canary(): return {'ok': True}

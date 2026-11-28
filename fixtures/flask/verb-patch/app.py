from flask import Flask
app = Flask(__name__)
@app.patch('/item')
def patch(): return 'ok'

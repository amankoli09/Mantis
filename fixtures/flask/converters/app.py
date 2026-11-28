from flask import Flask
app = Flask(__name__)
@app.get('/x/<int:id>/<uuid:u>/<path:p>/<float:x>/<any(a,b):choice>')
def show(id, u, p, x, choice): return 'ok'

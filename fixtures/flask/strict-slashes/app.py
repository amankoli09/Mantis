from flask import Flask
app = Flask(__name__)
@app.get('/trail/', strict_slashes=False)
def trail(): return 'ok'

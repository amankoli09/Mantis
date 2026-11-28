from flask import Flask
from flask_login import login_required
app = Flask(__name__)
@app.get('/private')
@login_required
def private(): return 'ok'

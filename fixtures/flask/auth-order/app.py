from flask import Flask
from flask_login import login_required
app = Flask(__name__)
@login_required
@app.get('/not-protected')
def not_protected(): return 'ok'

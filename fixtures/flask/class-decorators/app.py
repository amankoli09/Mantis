from flask import Flask
from flask.views import MethodView
from flask_login import login_required
app = Flask(__name__)
class Secure(MethodView):
    decorators = [login_required]
    def get(self): return 'ok'
app.add_url_rule('/secure', view_func=Secure.as_view('secure'))

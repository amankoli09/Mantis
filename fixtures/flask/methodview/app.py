from flask import Flask
from flask.views import MethodView
app = Flask(__name__)
class Users(MethodView):
    def get(self): return 'ok'
    def post(self): return 'ok'
app.add_url_rule('/users', view_func=Users.as_view('users'))

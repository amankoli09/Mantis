from flask import Flask, Blueprint
app = Flask(__name__)
v1 = Blueprint('v1', __name__, url_prefix='/v1')
users = Blueprint('users', __name__, url_prefix='/users')
@users.get('/<int:id>')
def get_user(id): return 'ok'
v1.register_blueprint(users)
app.register_blueprint(v1, url_prefix='/api')

from flask import Flask, Blueprint, abort
app = Flask(__name__); bp = Blueprint('bp', __name__, url_prefix='/api')
@bp.before_request
def guard(): abort(401)
@bp.get('/secret')
def secret(): return 'ok'
app.register_blueprint(bp)

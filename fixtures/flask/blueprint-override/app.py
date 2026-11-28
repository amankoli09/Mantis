from flask import Flask, Blueprint
app = Flask(__name__)
bp = Blueprint('bp', __name__, url_prefix='/api')
@bp.get('/pets')
def pets(): return 'ok'
app.register_blueprint(bp, url_prefix='/v2')

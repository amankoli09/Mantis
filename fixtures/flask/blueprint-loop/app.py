from flask import Flask, Blueprint
app = Flask(__name__)
bp1 = Blueprint('bp1', __name__, url_prefix='/one')
bp2 = Blueprint('bp2', __name__, url_prefix='/two')
@bp1.get('/a')
def a(): return 'ok'
@bp2.get('/b')
def b(): return 'ok'
for bp in [bp1, bp2]:
    app.register_blueprint(bp)

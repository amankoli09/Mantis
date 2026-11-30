from flask import Flask, Blueprint
app = Flask(__name__)
bp = Blueprint('bp', __name__, url_prefix='/api')
def ping(): return 'ok'
bp.add_url_rule('/ping', view_func=ping, methods=['PATCH'])
app.register_blueprint(bp)

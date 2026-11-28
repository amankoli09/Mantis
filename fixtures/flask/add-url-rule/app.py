from flask import Flask
app = Flask(__name__)
def ping(): return 'ok'
app.add_url_rule('/ping', view_func=ping, methods=['PUT'])

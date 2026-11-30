from flask import Flask
app = Flask(__name__)
@app.get('/items/<custom:item_id>')
def item(item_id): return 'ok'

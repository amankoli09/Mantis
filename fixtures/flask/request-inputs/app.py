from flask import Flask, request
app = Flask(__name__)
@app.post('/search')
def search():
    request.args.get('q'); request.form['name']; request.headers.get('X-Key')
    return request.get_json()

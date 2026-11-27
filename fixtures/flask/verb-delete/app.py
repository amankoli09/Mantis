from flask import Flask
app = Flask(__name__)
@app.delete('/item')
def delete(): return 'ok'

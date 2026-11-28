from flask import Flask
app = Flask(__name__)
@app.delete('/thing')
def remove():
    store.delete()
    return 'ok'

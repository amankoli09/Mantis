from flask import Flask
app = Flask(__name__)
PATH = '/x'
@app.get(PATH)
def x(): return 'ok'

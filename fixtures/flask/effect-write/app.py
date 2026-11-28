from flask import Flask
app = Flask(__name__)
@app.post('/save')
def save():
    db.session.commit()
    return 'ok'

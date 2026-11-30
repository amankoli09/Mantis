from flask import Flask, request
from wtforms import Form
app = Flask(__name__)
@app.post('/form')
def form(): return Form(request.form)

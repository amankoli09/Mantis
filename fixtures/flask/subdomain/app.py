from flask import Flask
app = Flask(__name__, subdomain_matching=True)
@app.get('/host', subdomain='api')
def host(): return 'ok'

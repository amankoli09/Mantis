from fastapi import FastAPI, Depends
app = FastAPI()
def require_login(): pass
@app.get('/account', dependencies=[Depends(require_login)])
def account(): return {}

from fastapi import FastAPI, Depends
app = FastAPI()
def bearer_auth(): pass
@app.get('/private', dependencies=[Depends(bearer_auth)])
def private(): return {}

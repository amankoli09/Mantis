from fastapi import FastAPI, Depends
app = FastAPI()
def api_key_auth(): pass
@app.get('/private', dependencies=[Depends(api_key_auth)])
def private(): return {}

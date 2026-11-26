from fastapi import FastAPI
app = FastAPI()
@app.post('/users', status_code=201)
def create_user(): return {}

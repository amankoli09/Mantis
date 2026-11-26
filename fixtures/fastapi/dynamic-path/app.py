from fastapi import FastAPI
app = FastAPI()
PATH = '/users'
@app.get(PATH)
def users(): return []

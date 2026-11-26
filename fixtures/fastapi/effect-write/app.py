from fastapi import FastAPI
app = FastAPI()
@app.post('/users')
def create(): return db.create({})

from fastapi import FastAPI
app = FastAPI()
@app.get('/users')
def users(): return db.find_all()

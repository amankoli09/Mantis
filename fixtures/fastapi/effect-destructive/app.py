from fastapi import FastAPI
app = FastAPI()
@app.delete('/users/{id}')
def destroy(id: int): return db.delete(id)

from fastapi import FastAPI
from pydantic import BaseModel
app = FastAPI()
class User(BaseModel): name: str
@app.get('/users/{id}', response_model=User)
def user(id: int): return {'name': 'Ada'}

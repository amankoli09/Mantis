from fastapi import FastAPI
import os
app = FastAPI()
@app.delete('/files/{name}')
def delete(name: str): os.remove(name)

from fastapi import FastAPI
app = FastAPI()
@app.put('/users/{user_id}')
def replace_user(user_id: int): return {}

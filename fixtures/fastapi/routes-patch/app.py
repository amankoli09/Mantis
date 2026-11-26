from fastapi import FastAPI
app = FastAPI()
@app.patch('/users/{user_id}')
def patch_user(user_id: int): return {}

from fastapi import FastAPI
app = FastAPI()
@app.delete('/users/{user_id}')
def delete_user(user_id: int): db.delete(user_id)

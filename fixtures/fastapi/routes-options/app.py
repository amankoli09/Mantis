from fastapi import FastAPI
app = FastAPI()
@app.options('/users')
def options_users(): return {}

from fastapi import FastAPI
app = FastAPI()
@app.post('/jobs', status_code=202)
def submit(): return {}

from fastapi import FastAPI, Header
app = FastAPI()
@app.get('/whoami')
def whoami(x_request_id: str = Header()): return {}

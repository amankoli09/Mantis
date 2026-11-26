from fastapi import FastAPI, Body
app = FastAPI()
@app.post('/echo')
def echo(value: str = Body(...)): return value

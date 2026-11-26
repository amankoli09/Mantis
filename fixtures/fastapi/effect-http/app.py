from fastapi import FastAPI
import httpx
app = FastAPI()
@app.post('/notify')
def notify(): return httpx.post('https://example.test')

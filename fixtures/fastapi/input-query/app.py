from fastapi import FastAPI
app = FastAPI()
@app.get('/search')
def search(q: str, page: int = 1): return []

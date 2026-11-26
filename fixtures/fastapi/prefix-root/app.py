from fastapi import FastAPI
app = FastAPI(root_path='/service')
@app.get('/health')
def health(): return {}

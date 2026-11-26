from fastapi import FastAPI
app = FastAPI()
@app.head('/health')
def health_head(): return None

from fastapi import FastAPI
app = FastAPI()
app.include_router(missing, prefix='/api')

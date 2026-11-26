from fastapi import FastAPI, APIRouter
app = FastAPI()
router = APIRouter()
@router.get('/users')
def users(): return []
app.include_router(router, prefix=PREFIX)

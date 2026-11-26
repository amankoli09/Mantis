from fastapi import FastAPI, APIRouter
app = FastAPI()
router = APIRouter(prefix='/v1')
@router.get('/users')
def users(): return []
app.include_router(router, prefix='/api')

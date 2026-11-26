from fastapi import FastAPI, APIRouter, Depends
app = FastAPI()
def require_auth(): pass
router = APIRouter(dependencies=[Depends(require_auth)])
@router.get('/private')
def private(): return {}
app.include_router(router)

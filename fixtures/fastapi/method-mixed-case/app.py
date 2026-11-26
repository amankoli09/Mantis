from fastapi import FastAPI
app = FastAPI()
@app.api_route('/mixed', methods=['get', 'delete'])
def mixed(): return {}

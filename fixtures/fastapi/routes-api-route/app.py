from fastapi import FastAPI
app = FastAPI()
@app.api_route('/ping', methods=['GET', 'POST'])
def ping(): return {'ok': True}

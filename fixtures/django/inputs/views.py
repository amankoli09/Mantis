from django.views.decorators.http import require_POST

@require_POST
def update(request, order_id):
    page = request.GET['page']
    token = request.headers['X-Token']
    title = request.POST['title']
    return None

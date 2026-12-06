from django.views.decorators.http import require_GET, require_http_methods

@require_GET
def health(request):
    return None

@require_http_methods(['GET', 'POST'])
def item(request, id):
    return None

from django.views.decorators.http import require_GET

@require_GET
def profile(request):
    return None

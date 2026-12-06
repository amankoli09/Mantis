from django.views.decorators.http import require_POST

@require_POST
def create(request):
    Note.objects.create(title='new')
    return None

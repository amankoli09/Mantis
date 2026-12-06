from django.views import View
from django.views.decorators.http import require_GET
from rest_framework.views import APIView

@require_GET
def plain(request):
    return None

class ReportView(View):
    def get(self, request, id): return None
    def post(self, request, id): return None

class WidgetView(APIView):
    def get(self, request): return None
    def delete(self, request): return None

from django.urls import path
from .views import plain, ReportView, WidgetView

urlpatterns = [
    path('plain/', plain),
    path('reports/<int:id>/', ReportView.as_view()),
    path('widgets/', WidgetView.as_view()),
]

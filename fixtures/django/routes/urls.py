from django.urls import path, re_path
from .views import health, item

urlpatterns = [
    path('health/', health),
    re_path(r'^items/(?P<id>\\d+)/$', item),
]

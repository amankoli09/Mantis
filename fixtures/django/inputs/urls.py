from django.urls import path
from .views import update

urlpatterns = [path('orders/<uuid:order_id>/', update)]

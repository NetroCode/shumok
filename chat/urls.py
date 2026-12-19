from django.urls import path

from . import views

urlpatterns = [
    path('', views.chat_list, name='chat_list'),
    path('chat/<int:pk>/', views.chat_detail, name='chat_detail'),
    path('chat/<int:pk>/send/', views.send_message, name='send_message'),
    path('chat/<int:pk>/messages/', views.fetch_messages, name='fetch_messages'),
    path('chat/<int:pk>/hide/', views.hide_chat, name='hide_chat'),
    path('chat/<int:pk>/leave/', views.leave_group, name='leave_group'),
    path('message/<int:pk>/edit/', views.edit_message, name='edit_message'),
    path('message/<int:pk>/delete/', views.delete_message, name='delete_message'),
    path('notifications/', views.notifications, name='notifications'),
    path('profile/', views.profile, name='profile'),
    path('about/', views.about, name='about'),
    path('chat/with/<int:user_id>/', views.start_private, name='start_private'),
    path('chat/group/create/', views.create_group, name='create_group'),
    path('chat/<int:pk>/group/rename/', views.rename_group, name='rename_group'),
    path('chat/<int:pk>/group/avatar/', views.group_avatar, name='group_avatar'),
    path('chat/<int:pk>/group/members/add/', views.add_group_members, name='add_group_members'),
    path('chat/<int:pk>/group/members/<int:user_id>/remove/', views.remove_group_member, name='remove_group_member'),
    path('chat/<int:pk>/group/delete/', views.delete_group, name='delete_group'),
    path('accounts/register/', views.register, name='register'),
]

from django.contrib import admin

from .models import Attachment, Chat, Message, Profile


@admin.register(Chat)
class ChatAdmin(admin.ModelAdmin):
    list_display = ('id', 'name', 'is_group', 'owner', 'created_at')
    filter_horizontal = ('members',)


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ('id', 'chat', 'author', 'text', 'created_at')
    list_filter = ('chat', 'author')


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'avatar', 'registration_ip')
    search_fields = ('user__username', 'registration_ip')
    readonly_fields = ('registration_ip',)


@admin.register(Attachment)
class AttachmentAdmin(admin.ModelAdmin):
    list_display = ('id', 'message', 'file', 'created_at')

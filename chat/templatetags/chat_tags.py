from django import template

register = template.Library()


@register.simple_tag
def avatar_url(user):
    profile = getattr(user, 'profile', None)
    if profile and profile.avatar:
        return profile.avatar.url
    return ''

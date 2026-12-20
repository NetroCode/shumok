def get_client_ip(request):
    """IP клиента с учётом reverse-proxy (X-Forwarded-For)."""
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if forwarded:
        return forwarded.split(',')[0].strip() or None
    return request.META.get('REMOTE_ADDR')
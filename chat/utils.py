import mimetypes

# MIME-типы, которые нельзя принимать: исполняемый код, скрипты и веб-разметка.
BLOCKED_MIME_TYPES = {
    'application/x-msdownload',
    'application/x-dosexec',
    'application/x-executable',
    'application/x-msdos-program',
    'application/x-msi',
    'application/x-sh',
    'application/x-shellscript',
    'text/x-shellscript',
    'application/x-php',
    'application/x-httpd-php',
    'text/x-php',
    'application/javascript',
    'text/javascript',
    'text/html',
    'application/xhtml+xml',
    'image/svg+xml',
}

# Сигнатуры опасного содержимого в начале файла.
_EXECUTABLE_MAGIC = (
    (b'MZ', 'application/x-msdownload'),
    (b'\x7fELF', 'application/x-executable'),
    (b'\xca\xfe\xba\xbe', 'application/x-executable'),
    (b'#!', 'text/x-shellscript'),
)

_MARKUP_PREFIXES = (
    (b'<!doctype html', 'text/html'),
    (b'<html', 'text/html'),
    (b'<head', 'text/html'),
    (b'<body', 'text/html'),
    (b'<script', 'application/javascript'),
    (b'<svg', 'image/svg+xml'),
    (b'<?php', 'application/x-httpd-php'),
)


def get_client_ip(request):
    """IP клиента с учётом reverse-proxy (X-Forwarded-For)."""
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if forwarded:
        return forwarded.split(',')[0].strip() or None
    return request.META.get('REMOTE_ADDR')


def sniff_mime(head):
    """Определяет опасный MIME-тип по первым байтам содержимого."""
    if not head:
        return None
    for magic, mime in _EXECUTABLE_MAGIC:
        if head.startswith(magic):
            return mime
    lowered = head.lstrip(b'\xef\xbb\xbf 	\r\n').lower()
    for prefix, mime in _MARKUP_PREFIXES:
        if lowered.startswith(prefix):
            return mime
    if lowered.startswith(b'<?xml') and b'<svg' in lowered:
        return 'image/svg+xml'
    if b'<?php' in lowered:
        return 'application/x-httpd-php'
    return None


def _find_ffmpeg():
    """Путь к ffmpeg: системный бинарник или встроенный (imageio-ffmpeg)."""
    import shutil

    path = shutil.which('ffmpeg')
    if path:
        return path
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def convert_voice_to_m4a(upload):
    """Конвертирует голосовое (webm/opus и т.п.) в m4a (AAC) через ffmpeg.

    Возвращает новый файл или None, если ffmpeg недоступен или конвертация
    не удалась (в этом случае исходный файл сохраняется как есть).
    """
    import os
    import shutil
    import subprocess
    import tempfile

    ffmpeg = _find_ffmpeg()
    if not ffmpeg:
        return None

    src_path = None
    temp_src_dir = None
    if hasattr(upload, 'temporary_file_path'):
        try:
            src_path = upload.temporary_file_path()
        except NotImplementedError:
            src_path = None
    if not src_path:
        # InMemoryUploadedFile: пишем содержимое во временный файл.
        temp_src_dir = tempfile.mkdtemp()
        src_path = os.path.join(temp_src_dir, os.path.basename(upload.name) or 'voice')
        with open(src_path, 'wb') as f:
            for chunk in upload.chunks():
                f.write(chunk)

    out_dir = tempfile.mkdtemp()
    out_path = os.path.join(out_dir, 'voice.m4a')
    try:
        # -movflags +faststart: метаданные MP4 в начале файла — иначе
        # Safari (iPhone) не может воспроизводить по ссылке и показывает «Ошибка».
        result = subprocess.run(
            [
                ffmpeg, '-y', '-i', src_path,
                '-c:a', 'aac', '-b:a', '96k',
                '-movflags', '+faststart',
                out_path,
            ],
            capture_output=True,
            timeout=60,
        )
        if result.returncode != 0 or not os.path.exists(out_path):
            return None
        with open(out_path, 'rb') as f:
            data = f.read()
    except Exception:
        return None
    finally:
        shutil.rmtree(out_dir, ignore_errors=True)
        if temp_src_dir:
            shutil.rmtree(temp_src_dir, ignore_errors=True)

    from django.core.files.base import ContentFile

    base = os.path.basename(upload.name)
    stem = os.path.splitext(base)[0]
    return ContentFile(data, name=stem + '.m4a')


def check_upload_mime(upload):
    """Проверяет MIME-тип файла: заявленный, по расширению и по содержимому.

    Возвращает текст ошибки или None, если файл безопасен.
    """
    declared = (getattr(upload, 'content_type', '') or '').split(';')[0].strip().lower()
    if declared in BLOCKED_MIME_TYPES:
        return f'Файлы типа {declared} запрещены'

    guessed, _ = mimetypes.guess_type(upload.name)
    if guessed and guessed.lower() in BLOCKED_MIME_TYPES:
        return f'Файлы типа {guessed} запрещены'

    pos = upload.tell() if hasattr(upload, 'tell') else 0
    head = upload.read(4096)
    upload.seek(pos)
    sniffed = sniff_mime(head)
    if sniffed:
        return f'Содержимое файла распознано как {sniffed} — такие файлы запрещены'
    return None
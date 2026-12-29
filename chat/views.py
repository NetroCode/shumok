import json
import os

from django.conf import settings
from django.contrib import messages
from django.contrib.auth import login
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_POST

from .forms import AvatarForm, RegisterForm
from .models import Attachment, Chat, Message, Profile, VIDEO_EXTENSIONS
from .utils import check_upload_mime, convert_voice_to_m4a, get_client_ip

BLOCKED_EXTENSIONS = {
    '.exe', '.bat', '.cmd', '.com', '.msi', '.scr', '.ps1', '.sh',
    '.js', '.vbs', '.php', '.html', '.htm', '.py',
}


def register(request):
    if request.user.is_authenticated:
        return redirect('chat_list')
    ip = get_client_ip(request)
    form = RegisterForm(request.POST or None, ip=ip)
    if request.method == 'POST' and form.is_valid():
        user = form.save()
        # Фиксируем IP регистрации для ограничения числа аккаунтов.
        profile = getattr(user, 'profile', None)
        if profile is not None:
            profile.registration_ip = ip
            profile.save(update_fields=['registration_ip'])
        login(request, user)
        return redirect('chat_list')
    return render(request, 'registration/register.html', {'form': form})


def _avatar_url(user):
    profile = getattr(user, 'profile', None)
    if profile and profile.avatar:
        return profile.avatar.url
    return ''


def _serialize(message):
    attachments = [
        {
            'id': a.pk,
            'url': a.file.url,
            'name': os.path.basename(a.file.name),
            'is_image': a.is_image,
            'is_audio': a.is_audio,
            'is_video': a.is_video,
        }
        for a in message.attachments.all()
    ]
    return {
        'id': message.pk,
        'author': message.author.username,
        'author_id': message.author_id,
        'avatar': _avatar_url(message.author),
        'text': message.text,
        'created_at': timezone.localtime(message.created_at).strftime('%H:%M'),
        'edited': message.edited_at is not None,
        'attachments': attachments,
    }


def _mark_read(chat, user):
    unread = list(
        chat.messages.exclude(author=user).exclude(read_by=user)
    )
    if unread:
        user.read_messages.add(*unread)


def _chat_partners(user):
    """Пользователи, с которыми у user есть личный чат."""
    private_chat_ids = Chat.objects.filter(
        is_group=False, members=user
    ).values_list('pk', flat=True)
    partner_ids = (
        Chat.members.through.objects.filter(chat_id__in=private_chat_ids)
        .exclude(user_id=user.pk)
        .values_list('user_id', flat=True)
    )
    return (
        User.objects.filter(pk__in=partner_ids)
        .exclude(pk=user.pk)
        .select_related('profile')
        .order_by('username')
    )


@login_required
def chat_list(request):
    chats = []
    for chat in Chat.objects.filter(members=request.user).exclude(hidden_by=request.user).distinct():
        last = chat.messages.select_related('author').last()
        unread = (
            chat.messages.exclude(author=request.user)
            .exclude(read_by=request.user)
            .count()
        )
        peer = None
        if not chat.is_group:
            peer = chat.members.exclude(pk=request.user.pk).select_related('profile').first()
        chats.append({
            'chat': chat,
            'title': chat.title_for(request.user),
            'peer': peer,
            'last': last,
            'unread': unread,
            'sort_key': last.created_at if last else chat.created_at,
        })
    chats.sort(key=lambda item: item['sort_key'], reverse=True)

    private_chats = [item for item in chats if not item['chat'].is_group]
    group_chats = [item for item in chats if item['chat'].is_group]
    unread_private = sum(item['unread'] for item in private_chats)
    unread_groups = sum(item['unread'] for item in group_chats)

    users = User.objects.exclude(pk=request.user.pk).select_related('profile').order_by('username')
    group_candidates = _chat_partners(request.user)
    return render(request, 'chat/list.html', {
        'chats': chats,
        'private_chats': private_chats,
        'group_chats': group_chats,
        'unread_private': unread_private,
        'unread_groups': unread_groups,
        'users': users,
        'group_candidates': group_candidates,
    })


@login_required
def chat_detail(request, pk):
    chat = get_object_or_404(Chat, pk=pk, members=request.user)
    chat.hidden_by.remove(request.user)
    _mark_read(chat, request.user)
    chat_messages = list(
        chat.messages.select_related('author__profile').prefetch_related('attachments')
    )
    peer = None
    if not chat.is_group:
        peer = chat.members.exclude(pk=request.user.pk).select_related('profile').first()
    is_owner = chat.is_group and chat.owner_id == request.user.pk
    member_candidates = []
    group_members = []
    if is_owner:
        existing_ids = set(chat.members.values_list('pk', flat=True))
        member_candidates = list(
            _chat_partners(request.user).exclude(pk__in=existing_ids)
        )
        group_members = list(
            chat.members.exclude(pk=request.user.pk)
            .select_related('profile')
            .order_by('username')
        )
    return render(request, 'chat/detail.html', {
        'chat': chat,
        'title': chat.title_for(request.user),
        'peer': peer,
        'is_owner': is_owner,
        'member_candidates': member_candidates,
        'group_members': group_members,
        'chat_messages': chat_messages,
        'last_id': chat_messages[-1].pk if chat_messages else 0,
    })


@login_required
@require_POST
def send_message(request, pk):
    chat = get_object_or_404(Chat, pk=pk, members=request.user)

    if request.content_type == 'application/json':
        try:
            data = json.loads(request.body or b'{}')
        except json.JSONDecodeError:
            return JsonResponse({'error': 'Некорректный запрос'}, status=400)
        text = (data.get('text') or '').strip()
        files = []
    else:
        text = (request.POST.get('text') or '').strip()
        files = request.FILES.getlist('files')

    if not text and not files:
        return JsonResponse({'error': 'Сообщение не может быть пустым'}, status=400)

    if len(files) > settings.MAX_ATTACHMENTS_PER_MESSAGE:
        return JsonResponse({
            'error': f'Можно прикрепить не более {settings.MAX_ATTACHMENTS_PER_MESSAGE} файлов'
        }, status=400)

    for upload in files:
        ext = os.path.splitext(upload.name)[1].lower()
        if ext in BLOCKED_EXTENSIONS:
            return JsonResponse({'error': f'Файлы типа {ext} запрещены'}, status=400)
        mime_error = check_upload_mime(upload)
        if mime_error:
            return JsonResponse({'error': mime_error}, status=400)
        if upload.size > settings.MAX_ATTACHMENT_SIZE:
            limit_mb = settings.MAX_ATTACHMENT_SIZE // (1024 * 1024)
            return JsonResponse(
                {'error': f'Файл «{upload.name}» больше {limit_mb} МБ'}, status=400
            )
        # Для видео лимит выше — с телефона файлы крупнее.
        if (
            os.path.splitext(upload.name)[1].lower() in VIDEO_EXTENSIONS
            and upload.size > settings.MAX_VIDEO_SIZE
        ):
            limit_mb = settings.MAX_VIDEO_SIZE // (1024 * 1024)
            return JsonResponse(
                {'error': f'Видео «{upload.name}» больше {limit_mb} МБ'}, status=400
            )

    message = Message.objects.create(chat=chat, author=request.user, text=text)
    for upload in files:
        attachment = Attachment(message=message, file=upload)
        try:
            attachment.validate()
        except Exception:
            # Не сохраняем битый файл — иначе в чате останется пустое место.
            attachment.file.delete(save=False)
            message.delete()
            return JsonResponse(
                {'error': f'Файл «{upload.name}» повреждён и не может быть отправлен'},
                status=400,
            )
        # Голосовые конвертируем в m4a (AAC), чтобы играли на всех устройствах.
        if attachment.is_audio:
            converted = convert_voice_to_m4a(upload)
            if converted is not None:
                attachment.file.delete(save=False)
                attachment.file = converted
        attachment.save()
    # Новое сообщение возвращает чат в список у тех, кто его скрыл.
    chat.hidden_by.clear()

    message = (
        Message.objects.select_related('author__profile')
        .prefetch_related('attachments')
        .get(pk=message.pk)
    )
    return JsonResponse(_serialize(message))


@login_required
@require_POST
def edit_message(request, pk):
    message = get_object_or_404(
        Message, pk=pk, author=request.user, chat__members=request.user
    )
    try:
        data = json.loads(request.body or b'{}')
    except json.JSONDecodeError:
        return JsonResponse({'error': 'Некорректный запрос'}, status=400)

    text = (data.get('text') or '').strip()
    if not text:
        return JsonResponse({'error': 'Текст сообщения не может быть пустым'}, status=400)

    message.text = text
    message.edited_at = timezone.now()
    message.save(update_fields=['text', 'edited_at'])

    message = (
        Message.objects.select_related('author__profile')
        .prefetch_related('attachments')
        .get(pk=message.pk)
    )
    return JsonResponse(_serialize(message))


@login_required
@require_POST
def delete_message(request, pk):
    message = get_object_or_404(
        Message, pk=pk, author=request.user, chat__members=request.user
    )
    for attachment in message.attachments.all():
        attachment.file.delete(save=False)
    message.delete()
    return JsonResponse({'ok': True})


@login_required
def fetch_messages(request, pk):
    chat = get_object_or_404(Chat, pk=pk, members=request.user)
    _mark_read(chat, request.user)

    chat_messages = (
        chat.messages.select_related('author__profile')
        .prefetch_related('attachments')
    )
    return JsonResponse({'messages': [_serialize(m) for m in chat_messages]})


@login_required
def notifications(request):
    try:
        exclude_chat = int(request.GET.get('exclude', 0) or 0)
    except (TypeError, ValueError):
        exclude_chat = 0

    chats = Chat.objects.filter(members=request.user).exclude(hidden_by=request.user)
    if exclude_chat:
        chats = chats.exclude(pk=exclude_chat)

    items = []
    total = 0
    for chat in chats:
        unread = (
            Message.objects.filter(chat=chat)
            .exclude(author=request.user)
            .exclude(read_by=request.user)
            .select_related('author')
            .prefetch_related('attachments')
        )
        count = unread.count()
        if not count:
            continue
        last = unread.last()
        preview = last.text or '📎 Вложение'
        items.append({
            'chat_id': chat.pk,
            'title': chat.title_for(request.user),
            'author': last.author.username,
            'text': preview[:80],
            'count': count,
            'message_id': last.pk,
            'url': f'/chat/{chat.pk}/',
        })
        total += count

    items.sort(key=lambda item: item['message_id'], reverse=True)
    return JsonResponse({'total': total, 'items': items})


def about(request):
    return render(request, 'chat/about.html')


@login_required
def profile(request):
    profile_obj, _ = Profile.objects.get_or_create(user=request.user)
    form = AvatarForm(request.POST or None, request.FILES or None)
    if request.method == 'POST' and form.is_valid():
        if profile_obj.avatar:
            profile_obj.avatar.delete(save=False)
        profile_obj.avatar = form.cleaned_data['avatar']
        profile_obj.save()
        messages.success(request, 'Аватар обновлён.')
        return redirect('profile')
    return render(request, 'chat/profile.html', {'form': form, 'profile': profile_obj})


@login_required
@require_POST
def start_private(request, user_id):
    other = get_object_or_404(User, pk=user_id)
    if other == request.user:
        return redirect('chat_list')

    candidates = (
        Chat.objects.filter(is_group=False, members=request.user)
        .filter(members=other)
        .distinct()
    )
    chat = next((c for c in candidates if c.members.count() == 2), None)
    if chat is None:
        chat = Chat.objects.create(is_group=False)
        chat.members.add(request.user, other)
    else:
        chat.hidden_by.remove(request.user)
    return redirect('chat_detail', pk=chat.pk)


@login_required
@require_POST
def hide_chat(request, pk):
    chat = get_object_or_404(Chat, pk=pk, is_group=False, members=request.user)
    chat.hidden_by.add(request.user)
    messages.success(request, 'Чат убран из списка.')
    return redirect('chat_list')


@login_required
@require_POST
def leave_group(request, pk):
    chat = get_object_or_404(Chat, pk=pk, is_group=True, members=request.user)
    chat.members.remove(request.user)
    chat.hidden_by.remove(request.user)

    remaining = chat.members.all()
    if not remaining.exists():
        if chat.avatar:
            chat.avatar.delete(save=False)
        for attachment in Attachment.objects.filter(message__chat=chat):
            attachment.file.delete(save=False)
        chat.delete()
        messages.success(request, 'Вы вышли из группы. Она удалена, так как других участников не осталось.')
        return redirect('chat_list')

    if chat.owner_id == request.user.pk:
        chat.owner = remaining.order_by('pk').first()
        chat.save(update_fields=['owner'])

    messages.success(request, 'Вы вышли из группы.')
    return redirect('chat_list')


@login_required
@require_POST
def create_group(request):
    name = (request.POST.get('name') or '').strip()
    member_ids = request.POST.getlist('members')

    if not name:
        messages.error(request, 'Укажите название группы.')
        return redirect('chat_list')

    members = list(_chat_partners(request.user).filter(pk__in=member_ids))
    if not members:
        messages.error(request, 'Выберите хотя бы одного участника из ваших чатов.')
        return redirect('chat_list')

    chat = Chat.objects.create(name=name, is_group=True, owner=request.user)
    chat.members.add(request.user, *members)
    return redirect('chat_detail', pk=chat.pk)


@login_required
@require_POST
def rename_group(request, pk):
    chat = get_object_or_404(Chat, pk=pk, is_group=True, owner=request.user)
    name = (request.POST.get('name') or '').strip()
    if not name:
        messages.error(request, 'Название группы не может быть пустым.')
        return redirect('chat_detail', pk=chat.pk)
    if len(name) > 100:
        messages.error(request, 'Название группы — не более 100 символов.')
        return redirect('chat_detail', pk=chat.pk)
    chat.name = name
    chat.save(update_fields=['name'])
    messages.success(request, 'Название группы обновлено.')
    return redirect('chat_detail', pk=chat.pk)


@login_required
@require_POST
def group_avatar(request, pk):
    chat = get_object_or_404(Chat, pk=pk, is_group=True, owner=request.user)
    form = AvatarForm(request.POST, request.FILES)
    if form.is_valid():
        if chat.avatar:
            chat.avatar.delete(save=False)
        chat.avatar = form.cleaned_data['avatar']
        chat.save(update_fields=['avatar'])
        messages.success(request, 'Аватар группы обновлён.')
    else:
        messages.error(request, 'Не удалось загрузить аватар: нужно изображение до 5 МБ.')
    return redirect('chat_detail', pk=chat.pk)


@login_required
@require_POST
def add_group_members(request, pk):
    chat = get_object_or_404(Chat, pk=pk, is_group=True, owner=request.user)
    member_ids = request.POST.getlist('members')
    existing_ids = set(chat.members.values_list('pk', flat=True))
    candidates = list(
        _chat_partners(request.user)
        .exclude(pk__in=existing_ids)
        .filter(pk__in=member_ids)
    )
    if candidates:
        chat.members.add(*candidates)
        messages.success(request, 'Участники добавлены.')
    else:
        messages.error(request, 'Выберите участников из ваших чатов.')
    return redirect('chat_detail', pk=chat.pk)


@login_required
@require_POST
def remove_group_member(request, pk, user_id):
    chat = get_object_or_404(Chat, pk=pk, is_group=True, owner=request.user)
    member = get_object_or_404(User, pk=user_id, chats=chat)
    if member.pk == chat.owner_id:
        messages.error(request, 'Нельзя удалить создателя группы.')
        return redirect('chat_detail', pk=chat.pk)
    chat.members.remove(member)
    messages.success(request, f'Участник {member.username} удалён из группы.')
    return redirect('chat_detail', pk=chat.pk)


@login_required
@require_POST
def delete_group(request, pk):
    chat = get_object_or_404(Chat, pk=pk, is_group=True, owner=request.user)
    if chat.avatar:
        chat.avatar.delete(save=False)
    for attachment in Attachment.objects.filter(message__chat=chat):
        attachment.file.delete(save=False)
    chat.delete()
    messages.success(request, 'Группа удалена.')
    return redirect('chat_list')

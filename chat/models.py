import os

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models.signals import post_save
from django.dispatch import receiver

IMAGE_EXTENSIONS = {'.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'}
AUDIO_EXTENSIONS = {
    '.webm', '.ogg', '.oga', '.mp3', '.m4a', '.wav', '.aac', '.flac', '.opus',
}
VIDEO_EXTENSIONS = {'.mp4', '.webm', '.mov', '.m4v', '.ogv', '.3gp', '.mkv', '.avi'}


class Profile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='profile'
    )
    avatar = models.ImageField('аватар', upload_to='avatars/', blank=True, null=True)
    registration_ip = models.GenericIPAddressField(
        'IP регистрации', null=True, blank=True, editable=False
    )

    class Meta:
        verbose_name = 'профиль'
        verbose_name_plural = 'профили'

    def __str__(self):
        return f'Профиль {self.user.username}'


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def create_profile(sender, instance, created, **kwargs):
    if created:
        Profile.objects.get_or_create(user=instance)


class Chat(models.Model):
    name = models.CharField('название', max_length=100, blank=True)
    is_group = models.BooleanField('групповой', default=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_chats',
        verbose_name='создатель',
    )
    avatar = models.ImageField('аватар группы', upload_to='group_avatars/', blank=True, null=True)
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL, related_name='chats', verbose_name='участники'
    )
    hidden_by = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name='hidden_chats',
        blank=True,
        verbose_name='скрыт у пользователей',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'чат'
        verbose_name_plural = 'чаты'

    def __str__(self):
        return self.name or f'Чат #{self.pk}'

    def title_for(self, user):
        if self.is_group:
            return self.name or 'Групповой чат'
        other = self.members.exclude(pk=user.pk).first()
        return other.username if other else 'Личный чат'


class Message(models.Model):
    chat = models.ForeignKey(
        Chat, on_delete=models.CASCADE, related_name='messages', verbose_name='чат'
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='messages', verbose_name='автор'
    )
    text = models.TextField('текст', blank=True)
    created_at = models.DateTimeField('отправлено', auto_now_add=True)
    edited_at = models.DateTimeField('изменено', null=True, blank=True)
    read_by = models.ManyToManyField(
        settings.AUTH_USER_MODEL, related_name='read_messages', blank=True
    )

    class Meta:
        ordering = ['created_at']
        indexes = [models.Index(fields=['chat', 'created_at'])]

    def __str__(self):
        return f'{self.author}: {self.text[:40]}'


class Attachment(models.Model):
    message = models.ForeignKey(
        Message, on_delete=models.CASCADE, related_name='attachments', verbose_name='сообщение'
    )
    file = models.FileField('файл', upload_to='attachments/%Y/%m/')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = 'вложение'
        verbose_name_plural = 'вложения'

    @property
    def extension(self):
        return os.path.splitext(self.file.name)[1].lower()

    @property
    def is_image(self):
        return self.extension in IMAGE_EXTENSIONS

    @property
    def is_voice(self):
        # Голосовые, записанные в чате, сохраняются как voice-*.webm.
        return os.path.basename(self.file.name).startswith('voice-')

    @property
    def is_audio(self):
        # .webm бывает и аудио, и видео — голосовые узнаём по имени файла.
        if self.extension == '.webm':
            return self.is_voice
        return self.extension in AUDIO_EXTENSIONS

    @property
    def is_video(self):
        return self.extension in VIDEO_EXTENSIONS and not self.is_audio

    def validate(self):
        """Проверяет, что изображение действительно открывается.

        Битые файлы браузер показывает пустым местом, поэтому отклоняем их.
        """
        if not self.is_image or not self.file:
            return
        try:
            from PIL import Image

            with Image.open(self.file) as image:
                image.verify()
        except Exception:
            raise ValidationError('Файл повреждён')

    def __str__(self):
        return os.path.basename(self.file.name)

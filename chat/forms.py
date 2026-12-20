from captcha.fields import CaptchaField
from django import forms
from django.conf import settings
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.contrib.auth.models import User

from .models import Profile

USERNAME_MAX_LENGTH = 50


class RegisterForm(UserCreationForm):
    username = forms.CharField(
        label='Имя пользователя',
        max_length=USERNAME_MAX_LENGTH,
        help_text=f'Не более {USERNAME_MAX_LENGTH} символов. Буквы, цифры и @/./+/-/_.',
    )
    captcha = CaptchaField(label='Введите код с картинки')

    def __init__(self, *args, ip=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.ip = ip

    def clean(self):
        cleaned_data = super().clean()
        limit = settings.MAX_ACCOUNTS_PER_IP
        if self.ip and Profile.objects.filter(registration_ip=self.ip).count() >= limit:
            raise forms.ValidationError(
                f'С этого IP-адреса уже зарегистрировано максимальное число '
                f'аккаунтов ({limit}).'
            )
        return cleaned_data

    class Meta(UserCreationForm.Meta):
        model = User
        fields = ('username',)


class LoginForm(AuthenticationForm):
    captcha = CaptchaField(label='Введите код с картинки')


class AvatarForm(forms.Form):
    avatar = forms.ImageField(label='Аватар')

    def clean_avatar(self):
        avatar = self.cleaned_data['avatar']
        if avatar.size > settings.MAX_AVATAR_SIZE:
            limit_mb = settings.MAX_AVATAR_SIZE // (1024 * 1024)
            raise forms.ValidationError(f'Файл слишком большой (максимум {limit_mb} МБ).')
        return avatar

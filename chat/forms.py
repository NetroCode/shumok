from django import forms
from django.conf import settings
from django.contrib.auth.forms import UserCreationForm
from django.contrib.auth.models import User

USERNAME_MAX_LENGTH = 50


class RegisterForm(UserCreationForm):
    username = forms.CharField(
        label='Имя пользователя',
        max_length=USERNAME_MAX_LENGTH,
        help_text=f'Не более {USERNAME_MAX_LENGTH} символов. Буквы, цифры и @/./+/-/_.',
    )

    class Meta(UserCreationForm.Meta):
        model = User
        fields = ('username',)


class AvatarForm(forms.Form):
    avatar = forms.ImageField(label='Аватар')

    def clean_avatar(self):
        avatar = self.cleaned_data['avatar']
        if avatar.size > settings.MAX_AVATAR_SIZE:
            limit_mb = settings.MAX_AVATAR_SIZE // (1024 * 1024)
            raise forms.ValidationError(f'Файл слишком большой (максимум {limit_mb} МБ).')
        return avatar

# Шумок

Мессенджер на Django: личные и групповые чаты, вложения и аватары, редактирование
и удаление сообщений, уведомления, тёмная/светлая тема, управление группами
(создатель может переименовать группу, сменить аватар, добавлять и удалять
участников, удалить группу), поиск по чатам и пользователям, страница «О нас».

## Локальный запуск (разработка)

```powershell
# Windows / PowerShell
.\venv\Scripts\python.exe manage.py migrate
.\venv\Scripts\python.exe manage.py runserver
```

Открыть http://127.0.0.1:8000

Файл `.env` для локальной разработки уже создан (`DJANGO_DEBUG=1`).
Почта в dev-режиме выводится в консоль.

## Что подготовлено для выкладки

| Файл | Назначение |
|------|------------|
| `requirements.txt` | Зависимости (Django, pillow, whitenoise, waitress) |
| `.env.example` | Шаблон переменных окружения |
| `.gitignore` | Не коммитить `.env`, БД, `media/`, `staticfiles/` |
| `config/wsgi.py` | WSGI-точка входа (`WSGI_APPLICATION`) для PythonAnywhere |

Файлы Docker/Render/Railway/VPS-конфигов удалены — проект настроен под PythonAnywhere.

Настройки читаются из переменных окружения (`.env` подхватывается автоматически):

- `DJANGO_DEBUG` — `0` в продакшене
- `DJANGO_SECRET_KEY` — обязательно, длинная случайная строка
- `DJANGO_ALLOWED_HOSTS` — домены через запятую
- `DJANGO_CSRF_TRUSTED_ORIGINS` — `https://домен`
- `DJANGO_SECURE_SSL_REDIRECT`, `DJANGO_SESSION_COOKIE_SECURE`,
  `DJANGO_CSRF_COOKIE_SECURE`, `DJANGO_SECURE_HSTS_SECONDS` — безопасность
- `DJANGO_EMAIL_*` — SMTP для продакшена
- `DJANGO_DB_PATH` — путь к SQLite-базе (по умолчанию `db.sqlite3` в корне)
- `DJANGO_MEDIA_ROOT` — путь к каталогу медиа (по умолчанию `media/` в корне)
- `PORT` — порт waitress (по умолчанию `8000`; на PythonAnywhere не нужен)

Сгенерировать секретный ключ:

```bash
python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```

## Выкладка на PythonAnywhere

### 1. Загрузить код на PythonAnywhere

Вариант А — через GitHub (рекомендуется):

1. Залейте проект в репозиторий на GitHub.
2. На PythonAnywhere: **Consoles → Bash**, затем:

```bash
git clone https://github.com/NetroCode/shumok.git shumok
cd shumok
```

Вариант Б — через архив:

1. Создайте архив проекта (без `venv/`, `.git/`, `db.sqlite3`, `media/`, `staticfiles/`).
2. Загрузите его в **Files** (или через `scp`) и распакуйте в `~/shumok`.

### 2. Виртуальное окружение и зависимости

На PythonAnywhere: **Consoles → Bash**:

```bash
cd ~/shumok
python3 -m venv venv
venv/bin/pip install -r requirements.txt
```

### 3. Файл `.env`

```bash
cd ~/shumok
cp .env.example .env
nano .env
```

Заполнить:

```ini
DJANGO_DEBUG=0
DJANGO_SECRET_KEY=<длинная случайная строка>
DJANGO_ALLOWED_HOSTS=ваш-логин.pythonanywhere.com
DJANGO_CSRF_TRUSTED_ORIGINS=https://ваш-логин.pythonanywhere.com
DJANGO_SECURE_SSL_REDIRECT=1
DJANGO_SESSION_COOKIE_SECURE=1
DJANGO_CSRF_COOKIE_SECURE=1
DJANGO_SECURE_HSTS_SECONDS=0
```

Сгенерировать секретный ключ (в консоли PythonAnywhere):

```bash
python3 -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```

### 4. Миграции, статика, администратор

```bash
cd ~/shumok
venv/bin/python manage.py migrate --noinput
venv/bin/python manage.py collectstatic --noinput
venv/bin/python manage.py createsuperuser
```

### 5. WSGI-файл

**Web → Add a new web app → Manual configuration → Python 3.x**.
Откройте вкладку **Web → WSGI configuration file** и замените содержимое на:

```python
import os
import sys

path = '/home/ВАШ-ЛОГИН/shumok'
if path not in sys.path:
    sys.path.append(path)

os.environ['DJANGO_SETTINGS_MODULE'] = 'config.settings'

from django.core.wsgi import get_wsgi_application
application = get_wsgi_application()
```

Замените `ВАШ-ЛОГИН` на ваш логин PythonAnywhere.

### 6. Статические файлы

**Web → Static files**:

- URL: `/static/`
- Directory: `/home/ВАШ-ЛОГИН/shumok/staticfiles/`

Медиа раздаётся приложением Django (`MEDIA_URL = '/media/'`), отдельная настройка
не нужна.

### 7. Перезапуск

**Web → Reload** (или кнопка «Reload» на вкладке Web).

### Обновление сайта

```bash
cd ~/shumok
git pull                      # если клонировали через git
venv/bin/pip install -r requirements.txt
venv/bin/python manage.py migrate --noinput
venv/bin/python manage.py collectstatic --noinput
```

Затем **Web → Reload** на PythonAnywhere.

## Резервные копии

Достаточно сохранять:

- файл базы: `db.sqlite3`
- каталог `media/` (аватары и вложения)

## Проверка готовности

```bash
python manage.py check --deploy
```

Ошибок быть не должно (предупреждения про HSTS-поддомены/преload —
опциональные, включайте только если уверены).
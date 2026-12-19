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
| `Dockerfile` | Образ для запуска в Docker |
| `docker-compose.yml` | Запуск контейнера с томами для БД и медиа |
| `deploy/nginx.conf` | Пример reverse-proxy nginx |
| `deploy/shumok.service` | Unit-файл systemd |
| `deploy/start.sh` | Скрипт миграций/сборки статики/запуска waitress |

Настройки читаются из переменных окружения (`.env` подхватывается автоматически):

- `DJANGO_DEBUG` — `0` в продакшене
- `DJANGO_SECRET_KEY` — обязательно, длинная случайная строка
- `DJANGO_ALLOWED_HOSTS` — домены через запятую
- `DJANGO_CSRF_TRUSTED_ORIGINS` — `https://домен`
- `DJANGO_SECURE_SSL_REDIRECT`, `DJANGO_SESSION_COOKIE_SECURE`,
  `DJANGO_CSRF_COOKIE_SECURE`, `DJANGO_SECURE_HSTS_SECONDS` — безопасность
- `DJANGO_EMAIL_*` — SMTP для продакшена
- `DJANGO_DB_PATH` — путь к SQLite-базе (по умолчанию `db.sqlite3` в корне)
- `PORT` — порт waitress (по умолчанию `8000`)

Сгенерировать секретный ключ:

```bash
python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```

## Вариант 1. VPS с Ubuntu (nginx + systemd + HTTPS)

Пошагово:

### 1. Подготовить сервер

```bash
sudo apt update
sudo apt install -y python3 python3-venv python3-pip nginx
sudo adduser --system --group --home /opt/shumok shumok
```

Скопировать проект на сервер (git clone или scp/rsync) в `/opt/shumok`,
например:

```bash
sudo -u shumok git clone <адрес-репозитория> /opt/shumok
# или распаковать архив в /opt/shumok
```

### 2. Создать окружение и установить зависимости

```bash
cd /opt/shumok
sudo -u shumok python3 -m venv venv
sudo -u shumok venv/bin/pip install -r requirements.txt
```

### 3. Настроить `.env`

```bash
cd /opt/shumok
sudo -u shumok cp .env.example .env
sudo -u shumok nano .env
```

Заполнить как минимум:

```ini
DJANGO_DEBUG=0
DJANGO_SECRET_KEY=<длинная случайная строка>
DJANGO_ALLOWED_HOSTS=shumok.example.com
DJANGO_CSRF_TRUSTED_ORIGINS=https://shumok.example.com
DJANGO_SECURE_SSL_REDIRECT=1
DJANGO_SESSION_COOKIE_SECURE=1
DJANGO_CSRF_COOKIE_SECURE=1
DJANGO_SECURE_HSTS_SECONDS=0
PORT=8000
```

> Пока не настроен HTTPS, поставьте `DJANGO_SECURE_SSL_REDIRECT=0`,
> `DJANGO_SESSION_COOKIE_SECURE=0`, `DJANGO_CSRF_COOKIE_SECURE=0`,
> иначе вход/формы работать не будут.

### 4. Миграции, статика, администратор

```bash
cd /opt/shumok
sudo -u shumok venv/bin/python manage.py migrate --noinput
sudo -u shumok venv/bin/python manage.py collectstatic --noinput
sudo -u shumok venv/bin/python manage.py createsuperuser
```

### 5. systemd

```bash
sudo cp deploy/shumok.service /etc/systemd/system/shumok.service
sudo nano /etc/systemd/system/shumok.service   # при необходимости поправить пути
sudo systemctl daemon-reload
sudo systemctl enable --now shumok
sudo systemctl status shumok
```

### 6. nginx и HTTPS

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/shumok
sudo nano /etc/nginx/sites-available/shumok    # заменить домен и путь
sudo ln -s /etc/nginx/sites-available/shumok /etc/nginx/sites-enabled/shumok
sudo nginx -t
sudo systemctl reload nginx
```

Для HTTPS (Let's Encrypt):

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d shumok.example.com
```

После получения сертификата включите в `.env`:

```ini
DJANGO_SECURE_SSL_REDIRECT=1
DJANGO_SESSION_COOKIE_SECURE=1
DJANGO_CSRF_COOKIE_SECURE=1
```

и перезапустите: `sudo systemctl restart shumok`.

### Обновление сайта

```bash
cd /opt/shumok
sudo -u shumok git pull
sudo -u shumok venv/bin/pip install -r requirements.txt
sudo -u shumok venv/bin/python manage.py migrate --noinput
sudo -u shumok venv/bin/python manage.py collectstatic --noinput
sudo systemctl restart shumok
```

## Вариант 2. Render (облако, без своего сервера)

В проекте есть `render.yaml` (Blueprint), который создаёт веб-сервис и
бесплатную PostgreSQL-базу. Приложение читает `DATABASE_URL`, а домен
`*.onrender.com` подхватывается автоматически из `RENDER_EXTERNAL_HOSTNAME`.

### Через Blueprint (автоматически)

1. Загрузите проект в репозиторий на GitHub/GitLab.
2. В Render: **New → Blueprint**, выберите репозиторий — Render найдёт `render.yaml`.
3. Нажмите **Apply**. Render создаст БД, веб-сервис, сгенерирует
   `DJANGO_SECRET_KEY` и выполнит сборку:
   `pip install -r requirements.txt && python manage.py collectstatic --noinput && python manage.py migrate --noinput`.
4. После деплоя сайт доступен по адресу `https://<имя-сервиса>.onrender.com`.

### Вручную (New → Web Service)

- Runtime: **Python 3**
- Build Command:
  `pip install -r requirements.txt && python manage.py collectstatic --noinput && python manage.py migrate --noinput`
- Start Command:
  `waitress-serve --listen=0.0.0.0:$PORT --threads=8 config.wsgi:application`
- Health Check Path: `/about/`
- Переменные окружения:
  - `DJANGO_DEBUG=0`
  - `DJANGO_SECRET_KEY` — длинная случайная строка (или Generate)
  - `DJANGO_SECURE_SSL_REDIRECT=1`, `DJANGO_SESSION_COOKIE_SECURE=1`, `DJANGO_CSRF_COOKIE_SECURE=1`
  - `DATABASE_URL` — строка подключения PostgreSQL (если создадите базу на Render;
    можно взять из раздела PostgreSQL → Internal Database URL)
  - `PYTHON_VERSION=3.13.14`
- Если база не подключена, приложение работает на SQLite, но на бесплатном плане
  файлы перезаписываются при передеплое.

### Администратор

После первого деплоя в Render → сервис → **Shell**:

```bash
python manage.py createsuperuser
```

### Медиа и база на бесплатном плане

- База данных: Render PostgreSQL (в `render.yaml` создаётся автоматически).
  Бесплатный тариф Render может ограничивать срок жизни БД — при необходимости
  переведите на платный.
- Аватары и вложения (`media/`) на бесплатном плане **не переживают передеплой**
  (файловая система эфемерная). Варианты:
  - платный план + **Disk** (в `render.yaml` есть закомментированный блок `disk`
    и переменная `DJANGO_MEDIA_ROOT=/var/data/media`);
  - либо внешнее хранилище (S3, Cloudinary и т.п.) — потребует доработки.

### Автодеплой

Render по умолчанию пересобирает и перезапускает сервис при каждом пуше в
выбранную ветку репозитория.

## Вариант 3. Docker / Docker Compose

На сервере с Docker:

```bash
cd /opt/shumok
cp .env.example .env
nano .env    # заполнить DJANGO_SECRET_KEY, домены, почту и т.п.
docker compose up -d --build
```

Сайт будет доступен на `http://сервер:8000`. База и медиа лежат в `./data` и
`./media` (тома). Если используете nginx на хосте, направьте его на
`127.0.0.1:8000` (см. `deploy/nginx.conf`).

Остановить/обновить:

```bash
docker compose down
docker compose up -d --build
```

## Вариант 4. Windows (локальный сервер)

```powershell
# Установить зависимости
.\venv\Scripts\python.exe -m pip install -r requirements.txt

# Для продакшена: отредактировать .env (DJANGO_DEBUG=0, секрет, хосты)
.\venv\Scripts\python.exe manage.py migrate
.\venv\Scripts\python.exe manage.py collectstatic --noinput
.\venv\Scripts\waitress-serve.exe --listen=0.0.0.0:8000 --threads=8 config.wsgi:application
```

## Резервные копии

Достаточно сохранять:

- файл базы: `db.sqlite3` (или `data/db.sqlite3` в Docker-томе)
- каталог `media/` (аватары и вложения)

## Проверка готовности

```bash
python manage.py check --deploy
```

Ошибок быть не должно (предупреждения про HSTS-поддомены/преload —
опциональные, включайте только если уверены).

winget install --id Git.Git -e
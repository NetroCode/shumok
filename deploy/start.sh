#!/usr/bin/env bash
# Запуск «Шумка» на сервере (без Docker).
# Использование: bash deploy/start.sh
# Перед запуском должен быть заполнен .env (см. .env.example).

set -euo pipefail

cd "$(dirname "$0")/.."

PYTHON="${PYTHON:-python3}"
PORT="${PORT:-8000}"
THREADS="${THREADS:-8}"

echo "==> Проверка настроек"
"$PYTHON" manage.py check --deploy || true

echo "==> Применение миграций"
"$PYTHON" manage.py migrate --noinput

echo "==> Сборка статики"
"$PYTHON" manage.py collectstatic --noinput

echo "==> Запуск waitress на 0.0.0.0:${PORT}"
exec "$PYTHON" -m waitress --listen="0.0.0.0:${PORT}" --threads="${THREADS}" config.wsgi:application

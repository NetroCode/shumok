(function () {
  const bell = document.getElementById('notif-bell');
  const badge = document.getElementById('notif-badge');
  const toastsEl = document.getElementById('toasts');
  if (!bell || !badge) return;

  const chatRoot = document.getElementById('chat');
  const excludeChat = chatRoot ? chatRoot.dataset.chatId : '';

  let firstRun = true;
  let seen = {};

  function showToast(title, text, url) {
    if (!toastsEl) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    const titleEl = document.createElement('div');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;
    const textEl = document.createElement('div');
    textEl.className = 'toast-text';
    textEl.textContent = text;
    toast.appendChild(titleEl);
    toast.appendChild(textEl);
    toast.addEventListener('click', () => {
      if (url) {
        window.location.href = url;
      } else {
        toast.remove();
      }
    });
    toastsEl.appendChild(toast);
    setTimeout(() => toast.remove(), 6000);
  }

  // Ошибки показываются шире и живут дольше, чтобы текст успевали прочитать.
  function showError(text) {
    if (!toastsEl) {
      window.alert(text);
      return;
    }
    const toast = document.createElement('div');
    toast.className = 'toast toast-error';
    const titleEl = document.createElement('div');
    titleEl.className = 'toast-title';
    titleEl.textContent = 'Ошибка';
    const textEl = document.createElement('div');
    textEl.className = 'toast-text';
    textEl.textContent = text;
    toast.appendChild(titleEl);
    toast.appendChild(textEl);
    toast.addEventListener('click', () => toast.remove());
    toastsEl.appendChild(toast);
    setTimeout(() => toast.remove(), 10000);
  }

  window.showToast = showToast;
  window.showError = showError;

  function setBadge(total) {
    if (total > 0) {
      badge.hidden = false;
      badge.textContent = total > 99 ? '99+' : String(total);
    } else {
      badge.hidden = true;
    }
  }

  function notifyBrowser(item) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      const notification = new Notification('Сообщение от ' + item.author, {
        body: item.text,
        tag: 'chat-' + item.chat_id,
      });
      notification.onclick = () => {
        window.focus();
        window.location.href = item.url;
      };
    } catch (error) {
      // Some browsers block notifications in insecure contexts — ignore.
    }
  }

  async function poll() {
    try {
      const url = '/notifications/' + (excludeChat ? '?exclude=' + encodeURIComponent(excludeChat) : '');
      const response = await fetch(url);
      if (response.ok) {
        const data = await response.json();
        setBadge(data.total);

        if (!firstRun) {
          data.items.forEach((item) => {
            const prev = seen[item.chat_id];
            if (!prev || item.message_id !== prev.message_id || item.count > prev.count) {
              showToast('Новое сообщение — ' + item.title, item.author + ': ' + item.text, item.url);
              notifyBrowser(item);
            }
          });
        }

        const nextSeen = {};
        data.items.forEach((item) => {
          nextSeen[item.chat_id] = { count: item.count, message_id: item.message_id };
        });
        seen = nextSeen;
        firstRun = false;
      }
    } catch (error) {
      // Ignore network errors, retry on the next tick.
    } finally {
      setTimeout(poll, 4000);
    }
  }

  bell.addEventListener('click', () => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  });

  poll();
})();

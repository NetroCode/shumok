(function () {
  const root = document.getElementById('chat');
  if (!root) return;

  const userId = Number(root.dataset.userId);
  const sendUrl = root.dataset.sendUrl;
  const fetchUrl = root.dataset.fetchUrl;
  const editUrlPattern = root.dataset.editUrl;
  const deleteUrlPattern = root.dataset.deleteUrl;
  const csrfToken = root.querySelector('[name=csrfmiddlewaretoken]').value;
  const messagesEl = document.getElementById('messages');
  const form = document.getElementById('message-form');
  const input = document.getElementById('message-input');
  const fileInput = document.getElementById('file-input');
  const attachBtn = document.getElementById('attach-btn');
  const filePreview = document.getElementById('file-preview');

  const MAX_FILES = 5;

  let selectedFiles = [];
  let editingId = null;

  const urlFor = (pattern, id) => pattern.replace('/0/', '/' + id + '/');

  function isNearBottom() {
    return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 80;
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function notifyError(message) {
    if (window.showToast) {
      window.showToast('Ошибка', message);
    } else {
      window.alert(message);
    }
  }

  function buildMessage(msg) {
    const own = msg.author_id === userId;
    const wrap = document.createElement('div');
    wrap.className = 'message ' + (own ? 'own' : 'other');
    wrap.dataset.id = msg.id;
    wrap._msg = msg;

    if (!own) {
      if (msg.avatar) {
        const img = document.createElement('img');
        img.className = 'msg-avatar';
        img.src = msg.avatar;
        img.alt = '';
        wrap.appendChild(img);
      } else {
        const letter = document.createElement('span');
        letter.className = 'msg-avatar msg-avatar-letter';
        letter.textContent = (msg.author || '?').slice(0, 1).toUpperCase();
        wrap.appendChild(letter);
      }
    }

    const body = document.createElement('div');
    body.className = 'message-body';

    const meta = document.createElement('div');
    meta.className = 'message-meta';
    meta.textContent = (own ? '' : msg.author + ' · ') + msg.created_at + (msg.edited ? ' · изменено' : '');

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (msg.text) {
      const text = document.createElement('div');
      text.className = 'bubble-text';
      text.textContent = msg.text;
      bubble.appendChild(text);
    }
    if (msg.attachments && msg.attachments.length) {
      const atts = document.createElement('div');
      atts.className = 'attachments';
      msg.attachments.forEach((a) => {
        const link = document.createElement('a');
        link.href = a.url;
        link.target = '_blank';
        link.rel = 'noopener';
        if (a.is_image) {
          link.className = 'attachment-img-link';
          const img = document.createElement('img');
          img.className = 'attachment-img';
          img.src = a.url;
          img.alt = a.name;
          link.appendChild(img);
        } else {
          link.className = 'attachment-file';
          link.textContent = '📎 ' + a.name;
        }
        atts.appendChild(link);
      });
      bubble.appendChild(atts);
    }

    body.appendChild(meta);
    body.appendChild(bubble);

    if (own) {
      const actions = document.createElement('div');
      actions.className = 'message-actions';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'msg-action';
      editBtn.dataset.action = 'edit';
      editBtn.title = 'Редактировать';
      editBtn.textContent = '✎';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'msg-action';
      delBtn.dataset.action = 'delete';
      delBtn.title = 'Удалить';
      delBtn.textContent = '🗑';
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      body.appendChild(actions);
    }

    wrap.appendChild(body);
    return wrap;
  }

  function removeEmptyHint() {
    const hint = messagesEl.querySelector('.empty-hint');
    if (hint) hint.remove();
  }

  function addEmptyHint() {
    if (messagesEl.querySelector('.message')) return;
    if (messagesEl.querySelector('.empty-hint')) return;
    const p = document.createElement('p');
    p.className = 'muted empty-hint';
    p.textContent = 'Сообщений пока нет — напишите первым!';
    messagesEl.appendChild(p);
  }

  function appendOne(msg) {
    const existing = messagesEl.querySelector('.message[data-id="' + msg.id + '"]');
    if (existing) return false;
    removeEmptyHint();
    messagesEl.appendChild(buildMessage(msg));
    return true;
  }

  function syncMessages(list) {
    const existing = new Map();
    messagesEl.querySelectorAll('.message').forEach((el) => {
      existing.set(Number(el.dataset.id), el);
    });

    const serverIds = new Set();
    let added = false;

    list.forEach((msg) => {
      serverIds.add(msg.id);
      const el = existing.get(msg.id);
      if (!el) {
        removeEmptyHint();
        messagesEl.appendChild(buildMessage(msg));
        added = true;
      } else if (JSON.stringify(el._msg) !== JSON.stringify(msg)) {
        if (editingId === msg.id) return;
        el.replaceWith(buildMessage(msg));
      }
    });

    existing.forEach((el, id) => {
      if (!serverIds.has(id)) {
        if (editingId === id) editingId = null;
        el.remove();
      }
    });

    addEmptyHint();
    return added;
  }

  function startEdit(wrap, id) {
    if (editingId) return;
    const msg = wrap._msg;
    if (!msg) return;

    const body = wrap.querySelector('.message-body');
    const bubble = body.querySelector('.bubble');
    const actions = body.querySelector('.message-actions');
    if (!bubble) return;

    editingId = id;
    bubble.hidden = true;
    if (actions) actions.hidden = true;

    const box = document.createElement('div');
    box.className = 'edit-box';
    const ta = document.createElement('textarea');
    ta.value = msg.text || '';
    ta.rows = 2;
    ta.maxLength = 4000;
    const btns = document.createElement('div');
    btns.className = 'edit-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-small';
    cancel.textContent = 'Отмена';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-primary btn-small';
    save.textContent = 'Сохранить';
    btns.appendChild(cancel);
    btns.appendChild(save);
    box.appendChild(ta);
    box.appendChild(btns);
    body.appendChild(box);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);

    function finish() {
      editingId = null;
      if (box.isConnected) {
        box.remove();
        bubble.hidden = false;
        if (actions) actions.hidden = false;
      }
    }

    async function saveEdit() {
      const text = ta.value.trim();
      if (!text) {
        notifyError('Текст сообщения не может быть пустым');
        return;
      }
      save.disabled = true;
      try {
        const response = await fetch(urlFor(editUrlPattern, id), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': csrfToken,
          },
          body: JSON.stringify({ text: text }),
        });
        if (response.ok) {
          const updated = await response.json();
          finish();
          wrap.replaceWith(buildMessage(updated));
        } else {
          save.disabled = false;
        }
      } catch (error) {
        save.disabled = false;
      }
    }

    cancel.addEventListener('click', finish);
    save.addEventListener('click', saveEdit);
    ta.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') finish();
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        saveEdit();
      }
    });
  }

  async function deleteMessage(wrap, id) {
    let confirmed = false;
    if (window.showConfirm) {
      confirmed = await window.showConfirm({
        title: 'Удаление сообщения',
        text: 'Удалить сообщение?',
        okText: 'Удалить',
      });
    } else {
      confirmed = window.confirm('Удалить сообщение?');
    }
    if (!confirmed) return;
    try {
      const response = await fetch(urlFor(deleteUrlPattern, id), {
        method: 'POST',
        headers: { 'X-CSRFToken': csrfToken },
      });
      if (response.ok) {
        if (editingId === id) editingId = null;
        wrap.remove();
        addEmptyHint();
      }
    } catch (error) {
      notifyError('Не удалось удалить сообщение');
    }
  }

  messagesEl.addEventListener('click', (event) => {
    const btn = event.target.closest('.msg-action');
    if (!btn) return;
    const wrap = btn.closest('.message');
    if (!wrap) return;
    const id = Number(wrap.dataset.id);
    if (btn.dataset.action === 'edit') startEdit(wrap, id);
    if (btn.dataset.action === 'delete') deleteMessage(wrap, id);
  });

  function resetInputHeight() {
    input.style.height = 'auto';
  }

  function renderFiles() {
    filePreview.innerHTML = '';
    if (!selectedFiles.length) {
      filePreview.hidden = true;
      return;
    }
    filePreview.hidden = false;
    selectedFiles.forEach((file, index) => {
      const chip = document.createElement('div');
      chip.className = 'file-chip';
      const name = document.createElement('span');
      name.textContent = '📎 ' + file.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '✕';
      remove.title = 'Убрать';
      remove.addEventListener('click', () => {
        selectedFiles.splice(index, 1);
        renderFiles();
      });
      chip.appendChild(name);
      chip.appendChild(remove);
      filePreview.appendChild(chip);
    });
  }

  function clearFiles() {
    selectedFiles = [];
    fileInput.value = '';
    renderFiles();
  }

  attachBtn.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', () => {
    const incoming = Array.from(fileInput.files || []);
    const combined = selectedFiles.concat(incoming);
    if (combined.length > MAX_FILES) {
      notifyError('Можно прикрепить не более ' + MAX_FILES + ' файлов');
    }
    selectedFiles = combined.slice(0, MAX_FILES);
    fileInput.value = '';
    renderFiles();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text && selectedFiles.length === 0) return;

    const files = selectedFiles.slice();
    const data = new FormData();
    data.append('text', text);
    files.forEach((f) => data.append('files', f));

    input.value = '';
    resetInputHeight();
    clearFiles();

    try {
      const response = await fetch(sendUrl, {
        method: 'POST',
        headers: { 'X-CSRFToken': csrfToken },
        body: data,
      });
      if (response.ok) {
        const message = await response.json();
        appendOne(message);
        scrollToBottom();
      } else {
        const err = await response.json().catch(() => ({}));
        notifyError(err.error || 'Не удалось отправить сообщение');
        input.value = text;
        selectedFiles = files;
        renderFiles();
      }
    } catch (error) {
      input.value = text;
      selectedFiles = files;
      renderFiles();
    }
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 160) + 'px';
  });

  async function poll() {
    try {
      const wasNearBottom = isNearBottom();
      const response = await fetch(fetchUrl);
      if (response.ok) {
        const data = await response.json();
        const added = syncMessages(data.messages);
        if (added && wasNearBottom) scrollToBottom();
      }
    } catch (error) {
      // Network hiccup — try again on the next tick.
    } finally {
      setTimeout(poll, 2000);
    }
  }

  scrollToBottom();
  input.focus();
  setTimeout(poll, 1500);
})();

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
  const galleryBtn = document.getElementById('gallery-btn');
  const galleryInput = document.getElementById('gallery-input');
  const filePreview = document.getElementById('file-preview');

  const MAX_FILES = 5;
  const MAX_VOICE_SECONDS = 300;

  let selectedFiles = [];
  let editingId = null;
  let pendingVoice = null; // { blob, mime, url } — запись до отправки

  const urlFor = (pattern, id) => pattern.replace('/0/', '/' + id + '/');

  function isNearBottom() {
    return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 80;
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function notifyError(message) {
    if (window.showError) {
      window.showError(message);
    } else if (window.showToast) {
      window.showToast('Ошибка', message);
    } else {
      window.alert(message);
    }
  }

  function buildBrokenAttachment(a) {
    const chip = document.createElement('span');
    chip.className = 'attachment-file attachment-broken';
    chip.textContent = '⚠ Файл повреждён: ' + a.name;
    chip.title = 'Не удалось открыть файл — он повреждён или недоступен';
    return chip;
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
        if (a.is_video) {
          const video = document.createElement('video');
          video.className = 'attachment-video';
          video.src = a.url;
          video.controls = true;
          video.preload = 'metadata';
          video.dataset.name = a.name;
          // Видео не помечаем как повреждённое: браузер может не уметь
          // воспроизвести кодек, хотя файл цел.
          atts.appendChild(video);
          return;
        }
        if (a.is_audio) {
          const audio = document.createElement('audio');
          audio.className = 'attachment-audio';
          audio.src = a.url;
          audio.controls = true;
          audio.preload = 'metadata';
          // Не помечаем аудио как «повреждённое» по event 'error':
          // мобильные браузеры часто не могут воспроизвести webm/opus,
          // хотя файл цел. Оставляем плеер и скачивание по ссылке.
          atts.appendChild(audio);
          return;
        }
        const link = document.createElement('a');
        link.href = a.url;
        link.target = '_blank';
        link.rel = 'noopener';
        if (a.is_image) {
          link.className = 'attachment-img-link';
          link.dataset.lightbox = 'image';
          link.dataset.preview = a.url;
          const img = document.createElement('img');
          img.className = 'attachment-img';
          img.src = a.url;
          img.alt = a.name;
          img.addEventListener('error', () => {
            link.replaceWith(buildBrokenAttachment(a));
          });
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

  // ---------- Просмотр изображений и видео (без скачивания) ----------
  const lightbox = document.createElement('div');
  lightbox.className = 'lightbox-overlay';
  lightbox.hidden = true;
  const lightboxMedia = document.createElement('div');
  lightboxMedia.className = 'lightbox-media';
  const lightboxActions = document.createElement('div');
  lightboxActions.className = 'lightbox-actions';
  const lightboxDownload = document.createElement('a');
  lightboxDownload.className = 'btn btn-small';
  lightboxDownload.textContent = 'Скачать';
  const lightboxClose = document.createElement('button');
  lightboxClose.type = 'button';
  lightboxClose.className = 'btn btn-small';
  lightboxClose.textContent = 'Закрыть';
  lightboxActions.appendChild(lightboxDownload);
  lightboxActions.appendChild(lightboxClose);
  lightbox.appendChild(lightboxMedia);
  lightbox.appendChild(lightboxActions);
  document.body.appendChild(lightbox);

  function closeLightbox() {
    if (lightbox.hidden) return;
    lightbox.hidden = true;
    lightboxMedia.innerHTML = '';
    document.body.style.overflow = '';
  }

  function openLightbox(url, name, isVideo) {
    lightboxMedia.innerHTML = '';
    let media;
    if (isVideo) {
      media = document.createElement('video');
      media.src = url;
      media.controls = true;
      media.autoplay = true;
      media.playsInline = true;
    } else {
      media = document.createElement('img');
      media.src = url;
      media.alt = name || '';
    }
    lightboxMedia.appendChild(media);
    lightboxDownload.href = url;
    lightboxDownload.download = name || '';
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-lightbox]');
    if (link) {
      event.preventDefault();
      openLightbox(link.dataset.preview || link.href, link.title || link.textContent, false);
      return;
    }
    const video = event.target.closest('.attachment-video');
    if (video && event.target !== video) {
      openLightbox(video.src, video.getAttribute('data-name') || '', true);
    }
  });

  lightbox.addEventListener('click', (event) => {
    if (event.target === lightbox) closeLightbox();
  });
  lightboxClose.addEventListener('click', closeLightbox);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeLightbox();
  });

  function resetInputHeight() {
    input.style.height = 'auto';
  }

  function renderFiles() {
    filePreview.innerHTML = '';
    if (!selectedFiles.length && !pendingVoice) {
      filePreview.hidden = true;
      return;
    }
    filePreview.hidden = false;

    if (pendingVoice) {
      const chip = document.createElement('div');
      chip.className = 'file-chip voice-chip';
      const label = document.createElement('span');
      label.textContent = '🎤 Голосовое';
      const audio = document.createElement('audio');
      audio.className = 'attachment-audio';
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = pendingVoice.url;
      const redo = document.createElement('button');
      redo.type = 'button';
      redo.textContent = '↻';
      redo.title = 'Перезаписать';
      redo.addEventListener('click', () => {
        clearVoice();
        startRecording();
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '✕';
      remove.title = 'Удалить запись';
      remove.addEventListener('click', () => {
        clearVoice();
        renderFiles();
      });
      chip.appendChild(label);
      chip.appendChild(audio);
      chip.appendChild(redo);
      chip.appendChild(remove);
      filePreview.appendChild(chip);
    }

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

  function clearVoice() {
    if (pendingVoice && pendingVoice.url) {
      URL.revokeObjectURL(pendingVoice.url);
    }
    pendingVoice = null;
    renderFiles();
  }

  function setPendingVoice(blob, mime) {
    clearVoice();
    pendingVoice = { blob: blob, mime: mime, url: URL.createObjectURL(blob) };
    renderFiles();
  }

  function voiceToFile() {
    if (!pendingVoice) return null;
    return new File([pendingVoice.blob], voiceFileName(pendingVoice.mime), {
      type: pendingVoice.mime || 'audio/webm',
    });
  }

  attachBtn.addEventListener('click', () => fileInput.click());

  // Галерея: на телефоне открывает выбор фото/видео из галереи,
  // на ПК — обычный выбор файлов с фильтром по изображениям и видео.
  if (galleryBtn) {
    galleryBtn.addEventListener('click', () => galleryInput.click());
  }

  function addSelectedFiles(inputEl) {
    const incoming = Array.from(inputEl.files || []);
    const combined = selectedFiles.concat(incoming);
    if (combined.length > MAX_FILES) {
      notifyError('Можно прикрепить не более ' + MAX_FILES + ' файлов');
    }
    selectedFiles = combined.slice(0, MAX_FILES);
    inputEl.value = '';
    renderFiles();
  }

  fileInput.addEventListener('change', () => addSelectedFiles(fileInput));

  if (galleryInput) {
    galleryInput.addEventListener('change', () => addSelectedFiles(galleryInput));
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    const voiceFile = voiceToFile();
    if (!text && selectedFiles.length === 0 && !voiceFile) return;

    const files = selectedFiles.slice();
    if (files.length + (voiceFile ? 1 : 0) > MAX_FILES) {
      notifyError('Можно прикрепить не более ' + MAX_FILES + ' файлов');
      return;
    }

    const data = new FormData();
    data.append('text', text);
    files.forEach((f) => data.append('files', f));
    if (voiceFile) data.append('files', voiceFile);

    input.value = '';
    resetInputHeight();
    clearFiles();
    clearVoice();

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
        if (voiceFile) {
          setPendingVoice(voiceFile, voiceFile.type);
        }
        renderFiles();
      }
    } catch (error) {
      input.value = text;
      selectedFiles = files;
      if (voiceFile) {
        setPendingVoice(voiceFile, voiceFile.type);
      }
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

  // ---------- Голосовые сообщения ----------
  const micBtn = document.getElementById('mic-btn');
  const recordStatus = document.getElementById('record-status');

  let mediaRecorder = null;
  let recordStream = null;
  let recordChunks = [];
  let recordTimer = null;
  let recordSeconds = 0;
  let recordStarting = false;

  // Порядок важен: сначала форматы, которые умеют и Chrome, и Safari.
  // Safari на iPhone не воспроизводит webm/opus, поэтому m4a (AAC) идёт раньше.
  const VOICE_MIME_CANDIDATES = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];

  function pickVoiceMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    return VOICE_MIME_CANDIDATES.find((mime) => MediaRecorder.isTypeSupported(mime)) || '';
  }

  function voiceExtension(mime) {
    if (!mime) return 'webm';
    if (mime.includes('ogg')) return 'ogg';
    if (mime.includes('mp4')) return 'm4a';
    return 'webm';
  }

  function voiceFileName(mime) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate())
      + '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
    return 'voice-' + stamp + '.' + voiceExtension(mime);
  }

  function renderRecordStatus() {
    if (!recordStatus) return;
    if (recordSeconds <= 0) {
      recordStatus.hidden = true;
      recordStatus.textContent = '';
      return;
    }
    const minutes = Math.floor(recordSeconds / 60);
    const seconds = recordSeconds % 60;
    recordStatus.hidden = false;
    recordStatus.textContent = '● ' + minutes + ':' + String(seconds).padStart(2, '0');
  }

  function stopRecordingTracks() {
    if (recordStream) {
      recordStream.getTracks().forEach((track) => track.stop());
      recordStream = null;
    }
  }

  function resetRecorderUi() {
    if (recordTimer) {
      clearInterval(recordTimer);
      recordTimer = null;
    }
    recordSeconds = 0;
    renderRecordStatus();
    if (micBtn) {
      micBtn.classList.remove('recording');
      micBtn.textContent = '🎤';
      micBtn.title = 'Записать голосовое сообщение';
    }
  }

  async function startRecording() {
    if (recordStarting || mediaRecorder) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      notifyError('Запись не поддерживается этим браузером');
      return;
    }
    recordStarting = true;
    try {
      recordStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      recordStarting = false;
      notifyError('Нет доступа к микрофону');
      return;
    }
    recordStarting = false;

    const mimeType = pickVoiceMime();
    try {
      mediaRecorder = new MediaRecorder(recordStream, mimeType ? { mimeType } : undefined);
    } catch (error) {
      stopRecordingTracks();
      notifyError('Не удалось начать запись');
      return;
    }

    recordChunks = [];
    mediaRecorder.addEventListener('dataavailable', (event) => {
      if (event.data && event.data.size) recordChunks.push(event.data);
    });
    mediaRecorder.addEventListener('stop', () => {
      const mime = (mediaRecorder && mediaRecorder.mimeType) || mimeType || 'audio/webm';
      const blob = new Blob(recordChunks, { type: mime });
      mediaRecorder = null;
      recordChunks = [];
      stopRecordingTracks();
      resetRecorderUi();
      if (blob.size < 1024) {
        notifyError('Запись слишком короткая');
        return;
      }
      // Запись остаётся в превью: можно прослушать, перезаписать, удалить
      // и отправить вместе с текстом.
      setPendingVoice(blob, mime);
    });

    recordSeconds = 0;
    renderRecordStatus();
    if (micBtn) {
      micBtn.classList.add('recording');
      micBtn.textContent = '⏹';
      micBtn.title = 'Остановить запись';
    }
    mediaRecorder.start();
    recordTimer = setInterval(() => {
      recordSeconds += 1;
      renderRecordStatus();
      if (recordSeconds >= MAX_VOICE_SECONDS) stopRecording();
    }, 1000);
  }

  function stopRecording() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    } else {
      stopRecordingTracks();
      resetRecorderUi();
    }
  }

  if (micBtn) {
    micBtn.addEventListener('click', () => {
      if (mediaRecorder) {
        stopRecording();
      } else {
        startRecording();
      }
    });
  }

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

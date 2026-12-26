(function () {
  // ---------- Тема ----------
  const THEME_KEY = 'shumok-theme';
  const root = document.documentElement;

  function currentTheme() {
    return root.dataset.theme === 'light' ? 'light' : 'dark';
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
      // localStorage недоступен — тема просто не запомнится.
    }
    document.querySelectorAll('.theme-toggle').forEach((btn) => {
      // Иконка показывает тему, на которую переключимся.
      btn.textContent = theme === 'light' ? '🌙' : '☀️';
      btn.title = theme === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему';
    });
  }

  document.querySelectorAll('.theme-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyTheme(currentTheme() === 'light' ? 'dark' : 'light');
    });
  });

  applyTheme(currentTheme());

  // ---------- Модальное подтверждение ----------
  const modal = document.getElementById('confirm-modal');
  const titleEl = document.getElementById('confirm-title');
  const textEl = document.getElementById('confirm-text');
  const okBtn = document.getElementById('confirm-ok');
  const cancelBtn = document.getElementById('confirm-cancel');

  let resolver = null;

  function close(result) {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = '';
    if (resolver) {
      const fn = resolver;
      resolver = null;
      fn(result);
    }
  }

  window.showConfirm = function (options) {
    const opts = options || {};
    if (!modal) {
      return Promise.resolve(window.confirm(opts.text || 'Подтвердите действие'));
    }
    titleEl.textContent = opts.title || 'Подтверждение';
    textEl.textContent = opts.text || '';
    okBtn.textContent = opts.okText || 'Подтвердить';
    okBtn.className = 'btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger');
    cancelBtn.textContent = opts.cancelText || 'Отмена';
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    okBtn.focus();
    return new Promise((resolve) => {
      resolver = resolve;
    });
  };

  if (modal) {
    okBtn.addEventListener('click', () => close(true));
    cancelBtn.addEventListener('click', () => close(false));
    modal.addEventListener('click', (event) => {
      if (event.target === modal) close(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modal.hidden) close(false);
    });
  }

  // Формы с data-confirm: показываем модалку вместо браузерного confirm.
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (!form.dataset.confirm || form.dataset.confirmed === '1') return;

    event.preventDefault();
    window.showConfirm({
      title: form.dataset.confirmTitle || 'Подтверждение',
      text: form.dataset.confirm,
      okText: form.dataset.confirmOk || 'Подтвердить',
    }).then((ok) => {
      if (!ok) return;
      form.dataset.confirmed = '1';
      form.submit();
    });
  });
})();

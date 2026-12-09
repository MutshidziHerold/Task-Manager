(() => {
  'use strict';

  const TASKS_KEY = 'taskmanager.tasks.v1';
  const SETTINGS_KEY = 'taskmanager.settings.v1';
  const PRIORITY_WEIGHT = { high: 0, med: 1, low: 2 };
  const PRIORITY_LABEL = { high: 'High priority', med: 'Medium priority', low: 'Low priority' };

  const $ = (sel) => document.querySelector(sel);

  /* ---------- Storage ---------- */
  function read(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value ?? fallback;
    } catch { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  }

  let tasks = read(TASKS_KEY, []);
  let settings = Object.assign({ lead: 10 }, read(SETTINGS_KEY, {}));
  let filter = 'all';
  let editingId = null;

  const save = () => write(TASKS_KEY, tasks);

  /* ---------- Helpers ---------- */
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const dueMs = (t) => (t.due ? new Date(t.due).getTime() : Infinity);

  function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
      if (key === 'class') node.className = val;
      else if (key === 'text') node.textContent = val;
      else if (['checked', 'value', 'disabled', 'selected'].includes(key)) node[key] = val;
      else node.setAttribute(key, val);
    }
    kids.forEach((k) => k && node.append(k));
    return node;
  }

  function relative(ms) {
    const mins = Math.round(Math.abs(ms) / 60000);
    if (mins < 1) return 'less than a minute';
    if (mins < 60) return `${mins} min`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return mins % 60 ? `${hours} h ${mins % 60} min` : `${hours} h`;
    const days = Math.floor(hours / 24);
    return days === 1 ? '1 day' : `${days} days`;
  }

  function formatDue(iso) {
    return new Date(iso).toLocaleString([], {
      weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  }

  function compare(a, b) {
    if (a.done !== b.done) return a.done ? 1 : -1;
    const ad = dueMs(a), bd = dueMs(b);
    if (ad !== bd) return ad < bd ? -1 : 1;
    const pw = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
    return pw || a.createdAt - b.createdAt;
  }

  /** Where a task stands: overdue, due soon, later, or no deadline. */
  function statusOf(t, now = Date.now()) {
    if (t.done) return { kind: 'done', label: 'Completed' };
    if (!t.due) return { kind: 'none', label: 'No deadline' };
    const diff = dueMs(t) - now;
    if (diff <= 0) return { kind: 'overdue', label: `Overdue by ${relative(diff)}` };
    if (diff <= settings.lead * 60000) return { kind: 'soon', label: `Due in ${relative(diff)}` };
    return { kind: 'later', label: `Due ${formatDue(t.due)}` };
  }

  /* ---------- Rendering ---------- */
  function renderFocus() {
    const box = $('#focus');
    const title = $('#focusTitle');
    const hint = $('#focusHint');
    const doneBtn = $('#focusDone');
    const next = tasks.filter((t) => !t.done).sort(compare)[0];

    box.classList.remove('is-overdue', 'is-soon', 'is-clear');

    if (!next) {
      box.classList.add('is-clear');
      title.textContent = tasks.length ? 'You are all caught up' : 'No tasks yet';
      hint.textContent = tasks.length
        ? 'Everything is done. Add a new task when you are ready.'
        : 'Add your first task below and it will show up here.';
      doneBtn.hidden = true;
      return;
    }

    const status = statusOf(next);
    title.textContent = next.text;
    doneBtn.hidden = false;
    doneBtn.dataset.id = next.id;

    if (status.kind === 'overdue') {
      box.classList.add('is-overdue');
      hint.textContent = `${status.label}. Do this one first.`;
    } else if (status.kind === 'soon') {
      box.classList.add('is-soon');
      hint.textContent = `${status.label}. Start it now.`;
    } else if (status.kind === 'later') {
      hint.textContent = `${status.label}. This is next on your list.`;
    } else {
      hint.textContent = 'No deadline. This is your highest-priority task.';
    }
  }

  function taskView(t) {
    if (t.id === editingId) return editView(t);

    const status = statusOf(t);
    const metaClass = status.kind === 'overdue' ? 'meta-overdue' : status.kind === 'soon' ? 'meta-soon' : '';

    const checkbox = el('input', {
      type: 'checkbox', checked: t.done, 'data-action': 'toggle', 'aria-label': `Mark "${t.text}" as done`,
    });
    const body = el('div', { class: 'task-body' },
      el('p', { class: 'task-text', text: t.text }),
      el('p', { class: 'task-meta' },
        el('span', { class: metaClass, text: status.label }),
        el('span', { text: PRIORITY_LABEL[t.priority] }),
      ),
    );
    const actions = el('div', { class: 'task-actions' },
      el('button', { class: 'btn btn-ghost btn-small', type: 'button', 'data-action': 'edit', text: 'Edit' }),
      el('button', { class: 'btn btn-ghost btn-small btn-danger', type: 'button', 'data-action': 'delete', text: 'Delete' }),
    );

    return el('li', { class: `task p-${t.priority}${t.done ? ' is-done' : ''}`, 'data-id': t.id }, checkbox, body, actions);
  }

  function editView(t) {
    const select = el('select', { 'data-edit': 'priority', 'aria-label': 'Priority' },
      el('option', { value: 'high', text: 'High', selected: t.priority === 'high' }),
      el('option', { value: 'med', text: 'Medium', selected: t.priority === 'med' }),
      el('option', { value: 'low', text: 'Low', selected: t.priority === 'low' }),
    );
    select.value = t.priority;

    const grid = el('div', { class: 'edit-grid' },
      el('input', { type: 'text', value: t.text, maxlength: '120', 'data-edit': 'text', 'aria-label': 'Task text' }),
      el('input', { type: 'datetime-local', value: t.due || '', 'data-edit': 'due', 'aria-label': 'Due date and time' }),
      select,
    );
    const body = el('div', { class: 'task-body' }, grid);
    const actions = el('div', { class: 'task-actions' },
      el('button', { class: 'btn btn-primary btn-small', type: 'button', 'data-action': 'save', text: 'Save' }),
      el('button', { class: 'btn btn-ghost btn-small', type: 'button', 'data-action': 'cancel', text: 'Cancel' }),
    );
    return el('li', { class: `task p-${t.priority}`, 'data-id': t.id }, body, actions);
  }

  function render() {
    const list = $('#taskList');
    list.replaceChildren();

    const shown = tasks
      .filter((t) => filter === 'all' || (filter === 'active' ? !t.done : t.done))
      .sort(compare);

    if (!shown.length) {
      const messages = {
        all: 'No tasks yet. Add one above to get started.',
        active: 'Nothing left to do. Nice work.',
        done: 'No completed tasks yet.',
      };
      list.append(el('li', { class: 'empty', text: messages[filter] }));
    } else {
      shown.forEach((t) => list.append(taskView(t)));
    }

    const active = tasks.filter((t) => !t.done).length;
    const done = tasks.length - active;
    $('#countAll').textContent = tasks.length;
    $('#countActive').textContent = active;
    $('#countDone').textContent = done;
    $('#leftCount').textContent = `${active} ${active === 1 ? 'task' : 'tasks'} left`;
    $('#clearDone').disabled = done === 0;

    document.querySelectorAll('.chip').forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.filter === filter);
    });

    renderFocus();
    updateTitle();
  }

  function updateTitle() {
    const urgent = tasks.filter((t) => ['overdue', 'soon'].includes(statusOf(t).kind)).length;
    document.title = urgent ? `(${urgent}) Task manager` : 'Task manager';
  }

  /* ---------- Reminders ---------- */
  function showToast(title, text, overdue = false) {
    const close = el('button', { type: 'button', 'aria-label': 'Dismiss reminder', text: 'Dismiss' });
    const toast = el('div', { class: `toast${overdue ? ' is-overdue' : ''}`, role: 'alert' },
      el('div', { class: 'toast-body' },
        el('p', { class: 'toast-title', text: title }),
        el('p', { class: 'toast-text', text }),
      ),
      close,
    );
    close.addEventListener('click', () => toast.remove());
    $('#toasts').append(toast);
    setTimeout(() => toast.remove(), 15000);
  }

  function notify(title, text, overdue = false) {
    showToast(title, text, overdue); // always works, even if browser alerts are blocked
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title, { body: text }); } catch { /* some browsers need a service worker */ }
    }
  }

  function checkReminders() {
    const now = Date.now();
    let changed = false;

    tasks.forEach((t) => {
      if (t.done || !t.due) return;
      const diff = dueMs(t) - now;

      if (diff <= 0 && !t.notifiedDue) {
        notify(`Due now: ${t.text}`, 'Time to work on this task.', true);
        t.notifiedDue = true;
        t.notifiedSoon = true;
        changed = true;
      } else if (diff > 0 && diff <= settings.lead * 60000 && !t.notifiedSoon) {
        notify(`Coming up: ${t.text}`, `Due in ${relative(diff)}. Start getting ready.`);
        t.notifiedSoon = true;
        changed = true;
      }
    });

    if (changed) save();
  }

  function updateNotifyButton() {
    const btn = $('#notifyBtn');
    if (!('Notification' in window)) {
      btn.textContent = 'Browser alerts not supported';
      btn.disabled = true;
    } else if (Notification.permission === 'granted') {
      btn.textContent = 'Reminders are on';
      btn.disabled = true;
    } else if (Notification.permission === 'denied') {
      btn.textContent = 'Reminders blocked';
      btn.disabled = true;
      btn.title = 'Allow notifications for this site in your browser settings. In-app reminders still work.';
    } else {
      btn.textContent = 'Turn on reminders';
      btn.disabled = false;
    }
  }

  /* ---------- Actions ---------- */
  function addTask(text, due, priority) {
    const now = Date.now();
    const diff = due ? new Date(due).getTime() - now : Infinity;
    tasks.push({
      id: uid(),
      text,
      due,
      priority,
      done: false,
      createdAt: now,
      // Skip alerts that are already in the past or inside the window when the task is created.
      notifiedSoon: diff <= settings.lead * 60000,
      notifiedDue: diff <= 0,
    });
    save();
    render();
  }

  function saveEdit(id, li) {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    const text = li.querySelector('[data-edit="text"]').value.trim();
    if (!text) { li.querySelector('[data-edit="text"]').focus(); return; }
    const due = li.querySelector('[data-edit="due"]').value;
    const diff = due ? new Date(due).getTime() - Date.now() : Infinity;

    t.text = text;
    t.priority = li.querySelector('[data-edit="priority"]').value;
    t.due = due;
    t.notifiedSoon = diff <= settings.lead * 60000;
    t.notifiedDue = diff <= 0;
    editingId = null;
    save();
    render();
  }

  /* ---------- Events ---------- */
  $('#taskForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#taskText');
    const text = input.value.trim();
    if (!text) return;
    addTask(text, $('#taskDue').value, $('#taskPriority').value);
    e.target.reset();
    $('#taskPriority').value = 'med';
    input.focus();
  });

  $('#taskList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const li = btn.closest('.task');
    const id = li && li.dataset.id;
    const action = btn.dataset.action;

    if (action === 'delete') {
      tasks = tasks.filter((t) => t.id !== id);
      if (editingId === id) editingId = null;
      save(); render();
    } else if (action === 'edit') {
      editingId = id; render();
      const field = document.querySelector('[data-edit="text"]');
      if (field) field.focus();
    } else if (action === 'save') {
      saveEdit(id, li);
    } else if (action === 'cancel') {
      editingId = null; render();
    }
  });

  $('#taskList').addEventListener('change', (e) => {
    if (e.target.dataset.action !== 'toggle') return;
    const t = tasks.find((x) => x.id === e.target.closest('.task').dataset.id);
    if (t) { t.done = e.target.checked; save(); render(); }
  });

  $('#taskList').addEventListener('keydown', (e) => {
    const li = e.target.closest('.task');
    if (!li || !editingId) return;
    if (e.key === 'Enter' && e.target.matches('input[type="text"]')) { e.preventDefault(); saveEdit(li.dataset.id, li); }
    if (e.key === 'Escape') { editingId = null; render(); }
  });

  $('#focusDone').addEventListener('click', (e) => {
    const t = tasks.find((x) => x.id === e.currentTarget.dataset.id);
    if (t) { t.done = true; save(); render(); }
  });

  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => { filter = chip.dataset.filter; render(); });
  });

  $('#clearDone').addEventListener('click', () => {
    tasks = tasks.filter((t) => !t.done);
    save(); render();
  });

  $('#leadSelect').addEventListener('change', (e) => {
    settings.lead = Number(e.target.value);
    write(SETTINGS_KEY, settings);
    checkReminders(); render();
  });

  $('#notifyBtn').addEventListener('click', async () => {
    if (!('Notification' in window)) return;
    await Notification.requestPermission();
    updateNotifyButton();
    if (Notification.permission === 'granted') {
      showToast('Reminders are on', 'You will get an alert before each task is due.');
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { checkReminders(); if (!editingId) render(); }
  });

  /* ---------- Start ---------- */
  $('#leadSelect').value = String(settings.lead);
  updateNotifyButton();
  checkReminders();
  render();

  // Re-check every 20 seconds. Skip re-rendering while a task is being edited.
  setInterval(() => {
    checkReminders();
    if (editingId) renderFocus(); else render();
  }, 20000);
})();

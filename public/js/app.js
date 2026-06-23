// ===================== STATE =====================
const app = {
  lists: [],
  todos: [],
  activeListId: null,
  filter: 'all',
  sortBy: 'order',
  sortOrder: 'asc',
  searchQuery: '',
  tagFilter: null,
  dragId: null,
  loading: false,
  offline: false,
  syncQueue: [],
  token: null,
  user: null,
  _renderPending: false,
  _cacheDirty: false
};

const pomo = {
  mode: 'focus',
  timeLeft: 1500,
  focusTime: 1500,
  breakTime: 300,
  longBreakTime: 900,
  sessions: 0,
  running: false,
  interval: null
};

let tagsBuffer = [];

// ===================== DOM =====================
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const el = id => document.getElementById(id);

const todoList = el('todoList');
const emptyState = el('emptyState');
const todoInput = el('todoInput');
const addBtn = el('addBtn');
const addTodoCard = el('addTodoCard');
const categorySelect = el('categorySelect');
const dueDateInput = el('dueDateInput');
const themeToggle = el('themeToggle');
const clearCompletedBtn = el('clearCompleted');
const totalCount = el('totalCount');
const activeCount = el('activeCount');
const completedCount = el('completedCount');
const itemCount = el('itemCount');
const progressBar = el('progressBar');
const progressCircle = el('progressCircle');
const progressPercent = el('progressPercent');
const progressLabel = el('progressLabel');
const CIRCUMFERENCE = 113.1;
const searchInput = el('searchInput');
const sortSelect = el('sortSelect');
const sortOrderBtn = el('sortOrderBtn');
const listsBar = el('listsBar');
const exportBtn = el('exportBtn');
const importBtn = el('importBtn');
const fileInput = el('fileInput');
const tagInput = el('tagInput');
const tagChips = el('tagChips');
const notesToggle = el('notesToggle');
const notesArrow = el('notesArrow');
const todoNotes = el('todoNotes');
const notesArea = el('notesArea');

const pomodoroTimer = el('pomodoroTimer');
const pomodoroMode = el('pomodoroMode');
const pomodoroStart = el('pomodoroStart');
const pomodoroReset = el('pomodoroReset');
const pomodoroSessions = el('pomodoroSessions');
const pomodoroCollapse = el('pomodoroCollapse');
const pomodoroBody = el('pomodoroBody');

const loadingOverlay = el('loadingOverlay');

// Auth
const authScreen = el('authScreen');
const appScreen = el('appScreen');
const loginForm = el('loginForm');
const signupForm = el('signupForm');
const loginUsername = el('loginUsername');
const loginPassword = el('loginPassword');
const signupUsername = el('signupUsername');
const signupPassword = el('signupPassword');
const loginError = el('loginError');
const signupError = el('signupError');
const headerUser = el('headerUser');
const logoutBtn = el('logoutBtn');

// ===================== API =====================
const API_BASE = window.API_BASE || '';
const API = API_BASE + '/api';
const AUTH = API_BASE + '/auth';

function getToken() { return localStorage.getItem('todo-token'); }
function setToken(t) { app.token = t; if (t) localStorage.setItem('todo-token', t); else localStorage.removeItem('todo-token'); }

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...opts.headers };
  const token = app.token || getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  try {
    const res = await fetch(API + path, {
      headers,
      ...opts
    });
    if (res.status === 401) {
      setToken(null);
      showAuth();
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    setOnline(true);
    return await res.json();
  } catch (e) {
    if (e.message === 'Unauthorized') throw e;
    if (e.name !== 'AbortError') {
      console.warn('API error, entering offline mode:', e.message);
      setOnline(false);
    }
    throw e;
  }
}

async function authApi(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...opts.headers };
  const token = app.token || getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(AUTH + path, { headers, ...opts });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return await res.json();
}

// ==================== TOAST ====================
const toastContainer = el('toastContainer');

function showToast(message, type = 'error', duration = 3500) {
  if (!toastContainer) return;
  const t = document.createElement('div');
  t.className = 'toast toast-' + type;
  t.textContent = message;
  toastContainer.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, duration);
}

// ==================== BATCHED RENDER ====================
function debounce(fn, ms) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

function requestRender() {
  if (app._renderPending) return;
  app._renderPending = true;
  requestAnimationFrame(() => { app._renderPending = false; render(); });
}

// ==================== CACHE ====================
function markCacheDirty() { app._cacheDirty = true; }

function saveCache() {
  if (!app._cacheDirty) return;
  app._cacheDirty = false;
  try {
    const data = {
      lists: app.lists,
      todos: {},
      activeListId: app.activeListId,
      filter: app.filter,
      sortBy: app.sortBy,
      sortOrder: app.sortOrder,
      syncQueue: app.syncQueue
    };
    app.lists.forEach(list => {
      data.todos[list.id] = list.id === app.activeListId ? app.todos : [];
    });
    localStorage.setItem('todo-cache-v2', JSON.stringify(data));
  } catch (e) {}
}

function loadCache() {
  try {
    const data = JSON.parse(localStorage.getItem('todo-cache-v2'));
    if (data && data.lists && data.lists.length) {
      app.lists = data.lists;
      app.activeListId = data.activeListId || app.lists[0].id;
      app.todos = (data.todos && data.todos[app.activeListId]) || [];
      app.filter = data.filter || 'all';
      app.sortBy = data.sortBy || 'order';
      app.sortOrder = data.sortOrder || 'asc';
      app.syncQueue = data.syncQueue || [];
      if (app.syncQueue.length) app.offline = true;
      return true;
    }
  } catch (e) {}
  return false;
}

function setOnline(online) {
  app.offline = !online;
  const banner = document.getElementById('offlineBanner');
  if (banner) banner.style.display = online ? 'none' : 'flex';
}

// ==================== SYNC ====================
async function syncQueued() {
  if (!app.syncQueue.length || app.offline) return;
  const queue = [...app.syncQueue];
  app.syncQueue = [];
  for (const op of queue) {
    try {
      await api(op.path, op.opts);
    } catch (e) {
      app.syncQueue.push(op);
      setOnline(false);
      return;
    }
  }
  // Re-fetch full state after sync
  try {
    const lists = await api('/lists');
    app.lists = lists;
    if (app.activeListId && lists.find(l => l.id === app.activeListId)) {
      const todos = await api(`/lists/${app.activeListId}/todos`);
      app.todos = todos;
    }
    markCacheDirty();
    setOnline(true);
    render();
  } catch (e) {}
}

function queueOrExec(path, opts, cb) {
  if (app.offline) {
    app.syncQueue.push({ path, opts });
    cb(true);
    markCacheDirty();
    render();
  } else {
    return api(path, opts).then(r => { cb(false, r); return r; }).catch(() => {
      app.syncQueue.push({ path, opts });
      setOnline(false);
      cb(true);
      markCacheDirty();
      render();
    });
  }
}

// ==================== AUTH UI ====================
function showAuth() {
  authScreen.style.display = 'flex';
  appScreen.style.display = 'none';
  loginUsername.focus();
}

function showApp() {
  authScreen.style.display = 'none';
  appScreen.style.display = 'block';
}

async function authRegister(username, password) {
  const result = await authApi('/register', {
    method: 'POST', body: JSON.stringify({ username, password })
  });
  setToken(result.token);
  app.user = result.user;
  headerUser.textContent = result.user.username;
}

async function authLogin(username, password) {
  const result = await authApi('/login', {
    method: 'POST', body: JSON.stringify({ username, password })
  });
  setToken(result.token);
  app.user = result.user;
  headerUser.textContent = result.user.username;
}

function authLogout() {
  setToken(null);
  app.user = null;
  headerUser.textContent = '';
  showAuth();
}

// ==================== DATA LOADING ====================
async function loadApp() {
  const token = getToken();
  if (!token) {
    showAuth();
    loadingOverlay.style.display = 'none';
    return;
  }
  app.token = token;
  try {
    const me = await authApi('/me');
    app.user = me.user;
    headerUser.textContent = me.user.username;
    showApp();

    const lists = await api('/lists');
    app.offline = false;
    app.lists = lists;
    if (lists.length === 0) {
      const list = await api('/lists', { method: 'POST', body: JSON.stringify({ name: 'General' }) });
      app.lists = [list];
      app.activeListId = list.id;
    } else {
      const saved = localStorage.getItem('todo-active-list');
      app.activeListId = saved && lists.find(l => l.id === saved) ? saved : lists[0].id;
    }
    await loadTodos();
    restorePomo();
    markCacheDirty();
    setOnline(true);
  } catch (e) {
    console.warn('Auth or server unavailable, using local cache');
    if (loadCache()) {
      showApp();
      restorePomo();
      render();
      setOnline(false);
    } else {
      showAuth();
    }
  } finally {
    loadingOverlay.style.display = 'none';
  }
}

async function loadTodos() {
  if (!app.activeListId) return;
  try {
    const todos = await api(`/lists/${app.activeListId}/todos`);
    app.todos = todos;
    markCacheDirty();
    setOnline(true);
    render();
  } catch (e) {
    const cached = JSON.parse(localStorage.getItem('todo-cache-v2') || '{}');
    if (cached.todos && cached.todos[app.activeListId]) {
      app.todos = cached.todos[app.activeListId];
      setOnline(false);
      render();
    }
  }
}

// ==================== LIST OPERATIONS ====================
async function switchList(id) {
  app.activeListId = id;
  localStorage.setItem('todo-active-list', id);
  app.filter = 'all';
  app.searchQuery = '';
  searchInput.value = '';
  app.tagFilter = null;
  await loadTodos();
}

async function createList() {
  const name = prompt('List name:');
  if (!name || !name.trim()) return;
  try {
    const list = await api('/lists', { method: 'POST', body: JSON.stringify({ name: name.trim() }) });
    app.lists.push(list);
    app.activeListId = list.id;
    localStorage.setItem('todo-active-list', list.id);
    await loadTodos();
  } catch (e) {
    if (!app.offline) showToast(e.message || 'Failed to create list');
  }
}

async function deleteList(id) {
  if (app.lists.length <= 1) return;
  if (!confirm(`Delete list "${app.lists.find(l => l.id === id).name}"?`)) return;
  try {
    await api(`/lists/${id}`, { method: 'DELETE' });
    app.lists = app.lists.filter(l => l.id !== id);
    if (app.activeListId === id) {
      app.activeListId = app.lists[0].id;
      localStorage.setItem('todo-active-list', app.lists[0].id);
    }
    await loadTodos();
  } catch (e) {
    if (!app.offline) showToast(e.message || 'Failed to delete list');
  }
}

// ==================== TODO OPERATIONS ====================
async function addTodo() {
  const text = todoInput.value.trim();
  if (!text) {
    todoInput.classList.add('shake');
    todoInput.style.borderColor = 'var(--danger)';
    todoInput.placeholder = 'Please enter a task...';
    setTimeout(() => {
      todoInput.classList.remove('shake');
      todoInput.style.borderColor = '';
      todoInput.placeholder = 'What needs to be done?';
    }, 1200);
    todoInput.focus();
    return;
  }

  try {
    const todo = await api('/todos', {
      method: 'POST',
      body: JSON.stringify({
        list_id: app.activeListId,
        text,
        category: categorySelect.value,
        tags: tagsBuffer,
        due_date: dueDateInput.value || '',
        notes: todoNotes.value.trim() || ''
      })
    });
    app.todos.unshift(todo);
    todoInput.value = '';
    dueDateInput.value = '';
    todoNotes.value = '';
    tagsBuffer = [];
    renderTagChips();
    notesArea.classList.remove('open');
    todoInput.focus();
    markCacheDirty();
    render();
  } catch (e) {
    if (app.offline) {
      app.todos.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2,6), list_id: app.activeListId, text, completed: false, category: categorySelect.value, tags: tagsBuffer, due_date: dueDateInput.value || '', notes: todoNotes.value.trim() || '', subtasks: [], created_at: Date.now(), sort_order: 0 });
      markCacheDirty();
      render();
      showToast('Saved offline — will sync when connected', 'warning');
    } else {
      showToast(e.message || 'Failed to add task');
    }
  }
}

async function deleteTodo(id) {
  try {
    await api(`/todos/${id}`, { method: 'DELETE' });
    app.todos = app.todos.filter(t => t.id !== id);
    markCacheDirty();
    render();
  } catch (e) {
    if (app.offline) {
      app.todos = app.todos.filter(t => t.id !== id);
      app.syncQueue.push({ path: `/todos/${id}`, opts: { method: 'DELETE' } });
      markCacheDirty();
      render();
      showToast('Saved offline — will sync', 'warning');
    } else {
      showToast(e.message || 'Failed to delete');
    }
  }
}

async function toggleTodo(id) {
  const todo = app.todos.find(t => t.id === id);
  if (!todo) return;
  todo.completed = !todo.completed;
  try {
    await api(`/todos/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ completed: todo.completed })
    });
    if (todo.completed) {
      const left = app.todos.filter(t => !t.completed).length;
      if (left === 0 && app.todos.length > 0) setTimeout(fireConfetti, 350);
    }
    markCacheDirty();
    render();
  } catch (e) { todo.completed = !todo.completed; if (!app.offline) showToast(e.message || 'Failed to toggle'); }
}

async function updateTodoText(id, text) {
  try {
    await api(`/todos/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ text })
    });
    const todo = app.todos.find(t => t.id === id);
    if (todo) { todo.text = text; markCacheDirty(); }
  } catch (e) { /* keep old text */ }
}

function startEdit(id) {
  const textEl = document.querySelector(`.todo-text[data-id="${id}"]`);
  const inputEl = document.querySelector(`.todo-edit-input[data-id="${id}"]`);
  if (!textEl || !inputEl) return;
  textEl.classList.add('editing');
  inputEl.classList.add('active');
  inputEl.focus();
  inputEl.select();
}

function finishEdit(id) {
  const textEl = document.querySelector(`.todo-text[data-id="${id}"]`);
  const inputEl = document.querySelector(`.todo-edit-input[data-id="${id}"]`);
  if (!textEl || !inputEl) return;
  const nt = inputEl.value.trim();
  if (nt) updateTodoText(id, nt);
  textEl.classList.remove('editing');
  inputEl.classList.remove('active');
  render();
}

async function clearCompleted() {
  const completed = app.todos.filter(t => t.completed);
  if (!completed.length) return;
  try {
    await Promise.all(completed.map(t => api(`/todos/${t.id}`, { method: 'DELETE' })));
    app.todos = app.todos.filter(t => !t.completed);
    markCacheDirty();
    render();
  } catch (e) {
    if (app.offline) {
      app.todos = app.todos.filter(t => !t.completed);
      completed.forEach(t => app.syncQueue.push({ path: `/todos/${t.id}`, opts: { method: 'DELETE' } }));
      markCacheDirty();
      render();
      showToast('Saved offline — will sync', 'warning');
    } else {
      showToast(e.message || 'Failed to clear completed');
    }
  }
}

async function reorderTodos() {
  try {
    const ids = app.todos.map(t => t.id);
    await api('/todos/reorder', {
      method: 'PUT',
      body: JSON.stringify({ todo_ids: ids })
    });
  } catch (e) {}
}

// ==================== SUBTASKS ====================
async function addSubtask(todoId, text) {
  try {
    const sub = await api(`/todos/${todoId}/subtasks`, {
      method: 'POST',
      body: JSON.stringify({ text })
    });
    const todo = app.todos.find(t => t.id === todoId);
    if (todo) {
      if (!todo.subtasks) todo.subtasks = [];
      todo.subtasks.push(sub);
      markCacheDirty();
      render();
    }
  } catch (e) {
    if (!app.offline) showToast(e.message || 'Failed to add subtask');
  }
}

async function toggleSubtask(todoId, subId) {
  const todo = app.todos.find(t => t.id === todoId);
  if (!todo || !todo.subtasks) return;
  const sub = todo.subtasks.find(s => s.id === subId);
  if (!sub) return;
  sub.completed = !sub.completed;
  try {
    await api(`/subtasks/${subId}`, {
      method: 'PUT',
      body: JSON.stringify({ completed: sub.completed })
    });
    markCacheDirty();
    render();
  } catch (e) {
    sub.completed = !sub.completed;
    markCacheDirty();
    render();
    if (!app.offline) showToast(e.message || 'Failed to update subtask');
  }
}

async function deleteSubtask(todoId, subId) {
  const todo = app.todos.find(t => t.id === todoId);
  if (!todo || !todo.subtasks) return;
  todo.subtasks = todo.subtasks.filter(s => s.id !== subId);
  markCacheDirty();
  try {
    await api(`/subtasks/${subId}`, { method: 'DELETE' });
    render();
  } catch (e) { await loadTodos(); }
}

// ==================== EXPORT / IMPORT ====================
async function exportData() {
  try {
    const data = await api('/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `todo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (e) { showToast(e.message || 'Export failed'); }
}

async function importData(file) {
  const reader = new FileReader();
  reader.onload = async e => {
    try {
      const data = JSON.parse(e.target.result);
      await api('/import', {
        method: 'POST',
        body: JSON.stringify(data)
      });
      await loadApp();
      showToast('Import successful!', 'success');
    } catch (err) {
      showToast('Import failed: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// ==================== BACKUP ====================
async function triggerBackup() {
  if (app.offline) { showToast('Cannot backup while offline'); return; }
  try {
    // Trigger a server-side file backup
    const result = await api('/backup', { method: 'POST' });
    if (result.backup) {
      showToast('Backup created: ' + result.backup, 'success');
    }
  } catch (e) {
    // Fallback: download JSON export
    await exportData();
    showToast('Server backup unavailable, downloaded JSON export', 'warning');
  }
}

function restoreFromBackup() {
  if (app.offline) { showToast('Cannot restore while offline'); return; }
  if (!confirm('Restore will replace all data from latest backup. Continue?')) return;
  api('/backup/restore', { method: 'POST' }).then(r => {
    if (r.success) {
      showToast('Database restored from backup', 'success');
      setTimeout(() => location.reload(), 1000);
    }
  }).catch(e => showToast('Restore failed: ' + e.message));
}

// ==================== TAGS ====================
function renderTagChips() {
  tagChips.innerHTML = tagsBuffer.map(t =>
    `<span class="tag-chip">${escapeHtml(t)} <button class="tag-del" data-tag="${escapeHtml(t)}">×</button></span>`
  ).join('');
}

tagInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    const t = tagInput.value.trim().toLowerCase();
    if (t && !tagsBuffer.includes(t)) {
      tagsBuffer.push(t);
      renderTagChips();
    }
    tagInput.value = '';
  }
  if (e.key === 'Backspace' && !tagInput.value && tagsBuffer.length) {
    tagsBuffer.pop();
    renderTagChips();
  }
});

tagChips.addEventListener('click', e => {
  const btn = e.target.closest('.tag-del');
  if (btn) {
    const tg = btn.dataset.tag;
    tagsBuffer = tagsBuffer.filter(t => t !== tg);
    renderTagChips();
  }
});

notesToggle.addEventListener('click', () => {
  notesArea.classList.toggle('open');
  notesArrow.classList.toggle('open');
});

// ==================== FILTERS ====================
function setFilter(f) { app.filter = f; requestRender(); }
function setSort(s) { app.sortBy = s; requestRender(); }
function toggleSortOrder() {
  app.sortOrder = app.sortOrder === 'asc' ? 'desc' : 'asc';
  sortOrderBtn.textContent = app.sortOrder === 'asc' ? '↑' : '↓';
  requestRender();
}
const onSearch = debounce(() => {
  app.searchQuery = searchInput.value.trim();
  requestRender();
}, 150);
searchInput.addEventListener('input', onSearch);

// ==================== THEME ====================
function toggleTheme() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (dark) {
    document.documentElement.removeAttribute('data-theme');
    themeToggle.textContent = '🌙';
    localStorage.setItem('todo-app-theme-pro', 'light');
  } else {
    document.documentElement.setAttribute('data-theme', 'dark');
    themeToggle.textContent = '☀️';
    localStorage.setItem('todo-app-theme-pro', 'dark');
  }
}

// ==================== POMODORO ====================
function formatTime(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function updatePomoDisplay() {
  pomodoroTimer.textContent = formatTime(pomo.timeLeft);
  const names = { focus: 'Focus', break: 'Break', longBreak: 'Long Break' };
  pomodoroMode.textContent = names[pomo.mode] || 'Focus';
  pomodoroSessions.textContent = pomo.sessions;
  pomodoroStart.textContent = pomo.running ? '⏸ Pause' : '▶ Start';
}

function savePomo() {
  localStorage.setItem('todo-pomo', JSON.stringify({
    mode: pomo.mode,
    timeLeft: pomo.timeLeft,
    sessions: pomo.sessions,
    running: false
  }));
}

function restorePomo() {
  try {
    const d = JSON.parse(localStorage.getItem('todo-pomo'));
    if (d) {
      pomo.mode = d.mode || 'focus';
      pomo.timeLeft = d.timeLeft || 1500;
      pomo.sessions = d.sessions || 0;
      if (d.running) { pomo.running = false; clearInterval(pomo.interval); }
    }
  } catch (e) {}
  updatePomoDisplay();
}

function pomoTick() {
  if (!pomo.running) return;
  pomo.timeLeft--;
  updatePomoDisplay();
  if (pomo.timeLeft <= 0) {
    pomo.running = false;
    clearInterval(pomo.interval);
    if (pomo.mode === 'focus') {
      pomo.sessions++;
      if (pomo.sessions % 4 === 0) { pomo.mode = 'longBreak'; pomo.timeLeft = pomo.longBreakTime; }
      else { pomo.mode = 'break'; pomo.timeLeft = pomo.breakTime; }
      try {
        if (Notification.permission === 'granted')
          new Notification('🍅 Pomodoro complete!', { body: 'Time for a break!' });
      } catch (e) {}
      fireConfetti();
    } else {
      pomo.mode = 'focus';
      pomo.timeLeft = pomo.focusTime;
      try {
        if (Notification.permission === 'granted')
          new Notification('⏰ Break over!', { body: 'Back to work!' });
      } catch (e) {}
    }
    updatePomoDisplay();
    savePomo();
  }
  savePomo();
}

function togglePomo() {
  if (pomo.running) {
    pomo.running = false;
    clearInterval(pomo.interval);
  } else {
    pomo.running = true;
    pomo.interval = setInterval(pomoTick, 1000);
  }
  updatePomoDisplay();
}

function resetPomo() {
  pomo.running = false;
  clearInterval(pomo.interval);
  pomo.mode = 'focus';
  pomo.timeLeft = pomo.focusTime;
  updatePomoDisplay();
  savePomo();
}

// ==================== CONFETTI ====================
function fireConfetti() {
  const colors = ['#0066cc','#3b82f6','#6366f1','#059669','#d97706','#db2777','#1a7ae6','#34d399'];
  const shapes = ['✦','●','■','▲','◆','⋆'];
  for (let i = 0; i < 60; i++) {
    const el = document.createElement('div');
    el.className = 'confetti-piece';
    el.textContent = shapes[Math.floor(Math.random() * shapes.length)];
    el.style.left = Math.random() * 100 + 'vw';
    el.style.top = '-20px';
    el.style.color = colors[Math.floor(Math.random() * colors.length)];
    el.style.fontSize = (6 + Math.random() * 10) + 'px';
    el.style.animationDuration = (2.5 + Math.random() * 2) + 's';
    el.style.animationDelay = Math.random() * 0.5 + 's';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 5000);
  }
}

// ==================== NOTIFICATIONS ====================
function checkOverdue() {
  if (Notification.permission !== 'granted') return;
  const today = new Date().toISOString().slice(0, 10);
  if (!app._notified) app._notified = new Set();
  app.todos.forEach(t => {
    if (!t.completed && t.due_date && t.due_date < today && !app._notified.has(t.id)) {
      app._notified.add(t.id);
      try { new Notification('⏰ Overdue!', { body: `"${t.text}" is overdue` }); } catch (e) {}
    }
  });
}

function requestNotification() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

// ==================== RENDER ====================
function escapeHtml(t) {
  const d = document.createElement('div');
  d.textContent = t; return d.innerHTML;
}

function dueLabel(dueDate) {
  if (!dueDate) return null;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const d = new Date(dueDate + 'T00:00:00');
  const diff = Math.ceil((d - t) / 86400000);
  const f = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (diff < 0) return { text: f + ' (overdue)', cls: 'overdue' };
  if (diff === 0) return { text: 'Today', cls: 'due-today' };
  if (diff === 1) return { text: 'Tomorrow', cls: '' };
  if (diff <= 7) return { text: f + ` (in ${diff}d)`, cls: '' };
  return { text: f, cls: '' };
}

function filteredTodos() {
  let t = [...app.todos];
  if (app.filter === 'active') t = t.filter(x => !x.completed);
  else if (app.filter === 'completed') t = t.filter(x => x.completed);
  if (app.tagFilter) t = t.filter(x => x.tags && x.tags.includes(app.tagFilter));
  if (app.searchQuery) {
    const q = app.searchQuery.toLowerCase();
    t = t.filter(x => x.text.toLowerCase().includes(q) || (x.notes||'').toLowerCase().includes(q));
  }
  const order = app.sortOrder === 'asc' ? 1 : -1;
  t.sort((a, b) => {
    if (app.sortBy === 'alpha') return order * a.text.localeCompare(b.text);
    if (app.sortBy === 'dueDate') {
      if (!a.due_date && !b.due_date) return 0;
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return order * a.due_date.localeCompare(b.due_date);
    }
    if (app.sortBy === 'created') return order * (a.created_at - b.created_at);
    return order * ((a.sort_order || 0) - (b.sort_order || 0));
  });
  return t;
}

function renderLists() {
  listsBar.innerHTML = '';
  app.lists.forEach(list => {
    const count = app.todos.filter(t => t.list_id === list.id && !t.completed).length;
    const tab = document.createElement('button');
    tab.className = 'list-tab' + (list.id === app.activeListId ? ' active' : '');
    tab.innerHTML = `<span class="list-name">${escapeHtml(list.name)}</span><span class="list-count">${count}</span>`;
    if (app.lists.length > 1) {
      const del = document.createElement('button');
      del.className = 'list-del';
      del.textContent = '×';
      del.onclick = e => { e.stopPropagation(); deleteList(list.id); };
      tab.appendChild(del);
    }
    tab.onclick = () => switchList(list.id);
    listsBar.appendChild(tab);
  });
  const addBtnEl = document.createElement('button');
  addBtnEl.className = 'list-add-btn';
  addBtnEl.textContent = '+ New list';
  addBtnEl.onclick = createList;
  listsBar.appendChild(addBtnEl);
}

function renderStats() {
  const total = app.todos.length;
  const active = app.todos.filter(x => !x.completed).length;
  const done = app.todos.filter(x => x.completed).length;
  totalCount.textContent = total;
  activeCount.textContent = active;
  completedCount.textContent = done;
  itemCount.textContent = `${total} item${total !== 1 ? 's' : ''}`;

  $$('.stat-card').forEach(el => el.classList.toggle('active-tab', el.dataset.filter === app.filter));

  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  progressBar.style.width = pct + '%';
  progressBar.classList.toggle('full', pct === 100);
  progressCircle.style.strokeDashoffset = CIRCUMFERENCE - (CIRCUMFERENCE * pct / 100);
  progressPercent.textContent = pct + '%';
  if (total === 0) progressLabel.textContent = 'Add your first task ✨';
  else if (pct === 100) progressLabel.textContent = 'All done! You rock! 🎉';
  else progressLabel.textContent = `${done} of ${total} done (${pct}%)`;
}

function buildTodoHTML(todo) {
  const due = dueLabel(todo.due_date);
  return `
    <div class="swipe-hint">🗑</div>
    <div class="todo-drag-handle">⠿</div>
    <div class="todo-checkbox ${todo.completed ? 'checked' : ''}" data-id="${todo.id}"></div>
    <div class="todo-content">
      <div class="todo-top">
        <div class="todo-text" data-id="${todo.id}">${escapeHtml(todo.text)}</div>
      </div>
      <input class="todo-edit-input" type="text" data-id="${todo.id}" value="${escapeHtml(todo.text)}">
      <div class="todo-meta">
        <span class="todo-category category-${todo.category}">${todo.category}</span>
        ${(todo.tags||[]).length ? `<div class="todo-tags">${todo.tags.map(tg => `<span class="todo-tag" data-tag="${escapeHtml(tg)}">${escapeHtml(tg)}</span>`).join('')}</div>` : ''}
        ${due ? `<span class="todo-due ${due.cls}">📅 ${due.text}</span>` : ''}
      </div>
      ${(todo.subtasks||[]).length ? `<div class="subtask-list">${todo.subtasks.map(st => `
        <div class="subtask-item" data-subtask-id="${st.id}">
          <div class="subtask-checkbox ${st.completed ? 'checked' : ''}"></div>
          <span class="subtask-text ${st.completed ? 'done' : ''}">${escapeHtml(st.text)}</span>
          <button class="subtask-del">×</button>
        </div>`).join('')}
        <div class="subtask-add">
          <input type="text" placeholder="+ subtask" data-parent="${todo.id}">
          <button data-parent="${todo.id}">Add</button>
        </div>
      </div>` : `<div class="subtask-list" style="display:none"><div class="subtask-add"><input type="text" placeholder="+ subtask" data-parent="${todo.id}"><button data-parent="${todo.id}">Add</button></div></div>`}
      ${todo.notes ? `<div class="todo-notes open">${escapeHtml(todo.notes)}</div>` : ''}
    </div>
    <div class="todo-actions">
      <button class="todo-action-btn subtask-toggle" data-id="${todo.id}" title="Subtasks">📋</button>
      <button class="todo-action-btn edit" data-id="${todo.id}" title="Edit">✏️</button>
      <button class="todo-action-btn delete" data-id="${todo.id}" title="Delete">🗑️</button>
    </div>`;
}

function attachTodoEvents(item, todo) {
  item.addEventListener('dragstart', onDragStart);
  item.addEventListener('dragend', onDragEnd);
  item.addEventListener('dragover', onDragOver);
  item.addEventListener('dragleave', onDragLeave);
  item.addEventListener('drop', onDrop);
  let startX = 0, currX = 0;
  item.addEventListener('touchstart', e => { startX = e.touches[0].clientX; }, { passive: true });
  item.addEventListener('touchmove', e => {
    currX = e.touches[0].clientX;
    const dx = currX - startX;
    if (Math.abs(dx) > 15) {
      item.classList.add('swiping');
      item.style.transform = `translateX(${dx}px)`;
      item.style.opacity = 1 - Math.min(Math.abs(dx) / 200, 0.6);
      const hint = item.querySelector('.swipe-hint');
      if (hint) hint.style.opacity = Math.min(Math.abs(dx) / 100, 1);
    }
  }, { passive: true });
  item.addEventListener('touchend', () => {
    item.classList.remove('swiping');
    const dx = currX - startX;
    if (Math.abs(dx) > 100) {
      const hint = item.querySelector('.swipe-hint');
      if (hint) hint.style.opacity = '0';
      deleteTodo(todo.id);
    } else {
      item.style.transform = '';
      item.style.opacity = '';
    }
  }, { passive: true });
}

function render() {
  saveCache();
  renderLists();
  renderStats();

  const filtered = filteredTodos();
  const existing = todoList.querySelectorAll('.todo-item');

  // Quick path: if no items changed, just reorder/hide existing elements
  let needsFullRebuild = false;
  if (existing.length !== filtered.length) needsFullRebuild = true;
  else {
    for (let i = 0; i < existing.length; i++) {
      if (existing[i].dataset.id !== filtered[i].id) { needsFullRebuild = true; break; }
    }
  }

  if (needsFullRebuild) {
    existing.forEach(el => el.remove());
    if (filtered.length === 0) {
      emptyState.style.display = 'block';
      if (app.todos.length === 0) {
        emptyState.querySelector('.empty-icon').textContent = '✨';
        emptyState.querySelector('h3').textContent = 'Nothing here yet';
        emptyState.querySelector('p').textContent = 'Add a task to get started';
      } else {
        emptyState.querySelector('.empty-icon').textContent = '🔍';
        emptyState.querySelector('h3').textContent = 'No todos match';
        emptyState.querySelector('p').textContent = 'Try a different filter or search';
      }
    } else {
      emptyState.style.display = 'none';
    }
    filtered.forEach((todo, i) => {
      const item = document.createElement('div');
      item.className = 'todo-item' + (todo.completed ? ' completed' : '');
      item.dataset.id = todo.id;
      item.draggable = true;
      item.style.animationDelay = (i * 0.04) + 's';
      item.innerHTML = buildTodoHTML(todo);
      attachTodoEvents(item, todo);
      if (emptyState.style.display !== 'none') todoList.appendChild(item);
      else todoList.insertBefore(item, emptyState);
    });
  } else {
    // Lightweight update: just update classes and visibility
    filtered.forEach((todo, i) => {
      const item = existing[i];
      const wasCompleted = item.classList.contains('completed');
      const nowCompleted = todo.completed;
      item.className = 'todo-item' + (nowCompleted ? ' completed' : '');
      if (wasCompleted !== nowCompleted) {
        const cb = item.querySelector('.todo-checkbox');
        if (cb) cb.className = 'todo-checkbox' + (nowCompleted ? ' checked' : '');
      }
    });
    // Show/hide empty state
    emptyState.style.display = filtered.length === 0 ? 'block' : 'none';
  }

  $$('.filter-btn[data-filter]').forEach(el => {
    el.classList.toggle('active', el.dataset.filter === app.filter);
  });
}

// ==================== DRAG & DROP ====================
function onDragStart(e) {
  app.dragId = e.target.closest('.todo-item').dataset.id;
  e.target.closest('.todo-item').classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
}
function onDragEnd(e) {
  e.target.closest('.todo-item').classList.remove('dragging');
  $$('.todo-item.drag-over').forEach(el => el.classList.remove('drag-over'));
}
function onDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const el = e.target.closest('.todo-item');
  if (el && el.dataset.id !== app.dragId) el.classList.add('drag-over');
}
function onDragLeave(e) {
  const el = e.target.closest('.todo-item');
  if (el) el.classList.remove('drag-over');
}
function onDrop(e) {
  e.preventDefault();
  const target = e.target.closest('.todo-item');
  if (!target || target.dataset.id === app.dragId) return;
  target.classList.remove('drag-over');

  const fromIdx = app.todos.findIndex(t => t.id === app.dragId);
  const toIdx = app.todos.findIndex(t => t.id === target.dataset.id);
  if (fromIdx === -1 || toIdx === -1) return;

  const [moved] = app.todos.splice(fromIdx, 1);
  app.todos.splice(toIdx, 0, moved);
  app.todos.forEach((t, i) => t.sort_order = i);
  app.sortBy = 'order';
  sortSelect.value = 'order';
  markCacheDirty();
  reorderTodos();
  render();
}

// ==================== EVENT LISTENERS ====================
addBtn.addEventListener('click', addTodo);
todoInput.addEventListener('keydown', e => { if (e.key === 'Enter') addTodo(); });
$$('.stat-card').forEach(el => el.addEventListener('click', () => setFilter(el.dataset.filter)));
$$('.filter-btn[data-filter]').forEach(el => {
  if (el.id !== 'categoryFilter') el.addEventListener('click', () => setFilter(el.dataset.filter));
});
sortSelect.addEventListener('change', () => setSort(sortSelect.value));
sortOrderBtn.addEventListener('click', toggleSortOrder);
clearCompletedBtn.addEventListener('click', clearCompleted);
themeToggle.addEventListener('click', toggleTheme);
exportBtn.addEventListener('click', exportData);
importBtn.addEventListener('click', () => fileInput.click());
el('backupBtn').addEventListener('click', triggerBackup);
el('exportTrigger').addEventListener('click', exportData);
el('importTrigger').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', e => { if (e.target.files[0]) importData(e.target.files[0]); });

el('backupTrigger').addEventListener('click', triggerBackup);
el('restoreTrigger').addEventListener('click', restoreFromBackup);

pomodoroStart.addEventListener('click', togglePomo);
pomodoroReset.addEventListener('click', resetPomo);
pomodoroCollapse.addEventListener('click', () => {
  const b = pomodoroBody;
  b.style.display = b.style.display === 'none' ? 'block' : 'none';
  pomodoroCollapse.textContent = b.style.display === 'none' ? '+' : '−';
});

// Delegated events
todoList.addEventListener('click', e => {
  const cb = e.target.closest('.todo-checkbox');
  if (cb) { toggleTodo(cb.dataset.id); return; }

  const db = e.target.closest('.todo-action-btn.delete');
  if (db) { deleteTodo(db.dataset.id); return; }

  const eb = e.target.closest('.todo-action-btn.edit');
  if (eb) { startEdit(eb.dataset.id); return; }

  const sb = e.target.closest('.todo-action-btn.subtask-toggle');
  if (sb) {
    const item = sb.closest('.todo-item');
    const subList = item.querySelector('.subtask-list');
    if (subList) {
      subList.style.display = subList.style.display === 'none' ? 'block' : 'none';
    }
    return;
  }

  const tx = e.target.closest('.todo-text');
  if (tx && !tx.classList.contains('editing')) { startEdit(tx.dataset.id); return; }

  const sc = e.target.closest('.subtask-checkbox');
  if (sc) {
    const item = sc.closest('.todo-item');
    const subItem = sc.closest('.subtask-item');
    toggleSubtask(item.dataset.id, subItem.dataset.subtaskId);
    return;
  }

  const sd = e.target.closest('.subtask-del');
  if (sd) {
    const item = sd.closest('.todo-item');
    const subItem = sd.closest('.subtask-item');
    deleteSubtask(item.dataset.id, subItem.dataset.subtaskId);
    return;
  }

  const tag = e.target.closest('.todo-tag');
  if (tag) {
    const tg = tag.dataset.tag;
    app.tagFilter = app.tagFilter === tg ? null : tg;
    requestRender();
    return;
  }

  const btn = e.target.closest('.subtask-add button');
  if (btn) {
    const input = btn.previousElementSibling;
    const text = input.value.trim();
    if (text) addSubtask(input.dataset.parent, text);
  }
});

todoList.addEventListener('keydown', e => {
  if (e.target.classList.contains('todo-edit-input')) {
    if (e.key === 'Enter') { e.preventDefault(); finishEdit(e.target.dataset.id); }
    if (e.key === 'Escape') finishEdit(e.target.dataset.id);
    return;
  }
  if (e.key === 'Enter' && e.target.closest('.subtask-add') && e.target.tagName === 'INPUT') {
    e.preventDefault();
    const input = e.target;
    const text = input.value.trim();
    if (text) addSubtask(input.dataset.parent, text);
  }
});

todoList.addEventListener('blur', e => {
  if (e.target.classList.contains('todo-edit-input')) finishEdit(e.target.dataset.id);
}, true);

// Auth events
loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  loginError.textContent = '';
  try {
    await authLogin(loginUsername.value, loginPassword.value);
    loginUsername.value = '';
    loginPassword.value = '';
    await loadApp();
  } catch (err) {
    loginError.textContent = err.message;
  }
});

signupForm.addEventListener('submit', async e => {
  e.preventDefault();
  signupError.textContent = '';
  try {
    await authRegister(signupUsername.value, signupPassword.value);
    signupUsername.value = '';
    signupPassword.value = '';
    await loadApp();
  } catch (err) {
    signupError.textContent = err.message;
  }
});

logoutBtn.addEventListener('click', () => { authLogout(); });

// Auth tab switching
document.querySelectorAll('.auth-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const show = tab.dataset.tab === 'login' ? loginForm : signupForm;
    const hide = tab.dataset.tab === 'login' ? signupForm : loginForm;
    show.style.display = '';
    hide.style.display = 'none';
    loginError.textContent = '';
    signupError.textContent = '';
  });
});

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); todoInput.focus(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); addTodo(); }
});

document.addEventListener('click', requestNotification, { once: true });

// ==================== INIT ====================
// Theme
if (localStorage.getItem('todo-app-theme-pro') === 'dark') {
  document.documentElement.setAttribute('data-theme', 'dark');
  themeToggle.textContent = '☀️';
}

sortOrderBtn.textContent = app.sortOrder === 'asc' ? '↑' : '↓';
updatePomoDisplay();

// Load data
loadApp();

// Date default
dueDateInput.value = '';

// Check overdue initially
setTimeout(checkOverdue, 3000);

// Consolidated periodic tasks (every 15s: cache flush, overdue check, offline sync)
setInterval(() => {
  saveCache();
  checkOverdue();
  if (app.offline) {
    if (app.syncQueue.length) syncQueued();
    fetch('/api/lists', { method: 'HEAD' }).then(r => {
      if (r.ok) { setOnline(true); if (app.syncQueue.length) syncQueued(); }
    }).catch(() => {});
  }
}, 15000);

// PWA
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

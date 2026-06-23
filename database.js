const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, 'data', 'todo.db');
const BACKUP_DIR = path.join(__dirname, 'data', 'backups');
const MAX_BACKUPS = 10;
let backupCounter = 0;

function ensureBackupDir() {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
}

function backupFilename() {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  return `todo-${ts}.db`;
}

function backupDb() {
  ensureBackupDir();
  try {
    if (!fs.existsSync(DB_PATH)) return null;
    const dest = path.join(BACKUP_DIR, backupFilename());
    fs.copyFileSync(DB_PATH, dest);
    pruneBackups();
    return path.basename(dest);
  } catch (e) {
    console.error('Backup failed:', e.message);
    return null;
  }
}

function restoreFromBackup(name) {
  ensureBackupDir();
  const src = name
    ? path.join(BACKUP_DIR, name)
    : latestBackupPath();
  if (!src || !fs.existsSync(src)) return false;
  try {
    fs.copyFileSync(src, DB_PATH);
    return true;
  } catch (e) {
    console.error('Restore from backup failed:', e.message);
    return false;
  }
}

function latestBackupPath() {
  ensureBackupDir();
  try {
    const files = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('todo-') && f.endsWith('.db'))
      .sort()
      .reverse();
    return files.length ? path.join(BACKUP_DIR, files[0]) : null;
  } catch {
    return null;
  }
}

function listBackups() {
  ensureBackupDir();
  try {
    return fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('todo-') && f.endsWith('.db'))
      .sort()
      .reverse()
      .map(name => {
        const stat = fs.statSync(path.join(BACKUP_DIR, name));
        return { name, size: stat.size, mtime: stat.mtime.toISOString() };
      });
  } catch {
    return [];
  }
}

function pruneBackups() {
  ensureBackupDir();
  try {
    const files = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('todo-') && f.endsWith('.db'))
      .sort();
    while (files.length > MAX_BACKUPS) {
      const oldest = files.shift();
      fs.unlinkSync(path.join(BACKUP_DIR, oldest));
    }
  } catch (e) {
    console.error('Prune backups failed:', e.message);
  }
}

let db = null;
let SQL = null;

async function initDatabase() {
  const initSqlJs = require('sql.js');
  SQL = await initSqlJs();
  ensureBackupDir();

  function tryOpenDb(path) {
    if (!fs.existsSync(path)) return new SQL.Database();
    const buffer = fs.readFileSync(path);
    try {
      const d = new SQL.Database(buffer);
      d.exec('SELECT 1');
      return d;
    } catch (e) {
      return null;
    }
  }

  db = tryOpenDb(DB_PATH);
  if (!db) {
    console.log('DB corrupted, restoring from latest backup...');
    if (restoreFromBackup()) {
      db = tryOpenDb(DB_PATH);
      if (db) console.log('Database restored from backup');
    }
  }
  if (!db) {
    console.log('Creating fresh database');
    db = new SQL.Database();
  }
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS lists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      user_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    )
  `);
  // Add user_id column if missing (for existing databases)
  try { db.run('ALTER TABLE lists ADD COLUMN user_id TEXT NOT NULL DEFAULT \'\''); } catch(e) {}
  db.run(`
    CREATE TABLE IF NOT EXISTS todos (
      id TEXT PRIMARY KEY,
      list_id TEXT NOT NULL,
      text TEXT NOT NULL,
      completed INTEGER DEFAULT 0,
      category TEXT DEFAULT 'other',
      tags TEXT DEFAULT '[]',
      due_date TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS subtasks (
      id TEXT PRIMARY KEY,
      todo_id TEXT NOT NULL,
      text TEXT NOT NULL,
      completed INTEGER DEFAULT 0
    )
  `);
  db.run('CREATE INDEX IF NOT EXISTS idx_todos_list_id ON todos(list_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_subtasks_todo_id ON subtasks(todo_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_lists_user_id ON lists(user_id)');

  saveDb();

  // Auto-save periodically
  setInterval(saveDb, 5000);
}

function saveDb() {
  if (!db) return;
  try {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
    // File-level backup every 5th save (every ~25s with auto-save interval)
    backupCounter = (backupCounter + 1) % 5;
    if (backupCounter === 0) backupDb();
  } catch (e) {
    console.error('Failed to save database:', e.message);
  }
}

function query(sql, params = []) {
  const stmt = db.prepare(sql);
  if (sql.trim().toUpperCase().startsWith('SELECT') || sql.trim().toUpperCase().startsWith('WITH')) {
    const rows = [];
    stmt.bind(params);
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  } else {
    stmt.bind(params);
    stmt.step();
    stmt.free();
    saveDb();
    return null;
  }
}

function get(sql, params = []) {
  const rows = query(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function run(sql, params = []) {
  query(sql, params);
}

// --- Users ---
function createUser(id, username, passwordHash) {
  run('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)',
    [id, username, passwordHash, Date.now()]);
  return get('SELECT id, username, created_at FROM users WHERE id = ?', [id]);
}

function getUserByUsername(username) {
  return get('SELECT * FROM users WHERE username = ?', [username]);
}

function getUserById(id) {
  return get('SELECT id, username, created_at FROM users WHERE id = ?', [id]);
}

// --- Lists ---
function getLists(userId) {
  return query('SELECT * FROM lists WHERE user_id = ? ORDER BY created_at ASC', [userId]);
}

function getList(id, userId) {
  return get('SELECT * FROM lists WHERE id = ? AND user_id = ?', [id, userId]);
}

function createList(id, name, userId) {
  run('INSERT INTO lists (id, name, user_id, created_at) VALUES (?, ?, ?, ?)',
    [id, name, userId, Date.now()]);
  return getList(id, userId);
}

function deleteList(id, userId) {
  run('DELETE FROM subtasks WHERE todo_id IN (SELECT id FROM todos WHERE list_id = ?)', [id]);
  run('DELETE FROM todos WHERE list_id = ?', [id]);
  run('DELETE FROM lists WHERE id = ? AND user_id = ?', [id, userId]);
}

// --- Todos ---
function getTodos(listId) {
  const rows = query('SELECT * FROM todos WHERE list_id = ? ORDER BY sort_order ASC, created_at ASC', [listId]);
  return rows.map(parseTodo);
}

function getTodo(id) {
  const row = get('SELECT * FROM todos WHERE id = ?', [id]);
  return row ? parseTodo(row) : null;
}

function createTodo(id, listId, text, category, tags, dueDate, notes, sortOrder) {
  run('INSERT INTO todos (id, list_id, text, completed, category, tags, due_date, notes, sort_order, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?)',
    [id, listId, text, category, JSON.stringify(tags), dueDate, notes, sortOrder, Date.now()]);
  return getTodo(id);
}

function updateTodo(id, fields) {
  const sets = [];
  const vals = [];
  if (fields.text !== undefined) { sets.push('text = ?'); vals.push(fields.text); }
  if (fields.completed !== undefined) { sets.push('completed = ?'); vals.push(fields.completed ? 1 : 0); }
  if (fields.category !== undefined) { sets.push('category = ?'); vals.push(fields.category); }
  if (fields.tags !== undefined) { sets.push('tags = ?'); vals.push(JSON.stringify(fields.tags)); }
  if (fields.due_date !== undefined) { sets.push('due_date = ?'); vals.push(fields.due_date); }
  if (fields.notes !== undefined) { sets.push('notes = ?'); vals.push(fields.notes); }
  if (fields.sort_order !== undefined) { sets.push('sort_order = ?'); vals.push(fields.sort_order); }
  if (sets.length === 0) return getTodo(id);
  vals.push(id);
  run(`UPDATE todos SET ${sets.join(', ')} WHERE id = ?`, vals);
  return getTodo(id);
}

function deleteTodo(id) {
  run('DELETE FROM subtasks WHERE todo_id = ?', [id]);
  run('DELETE FROM todos WHERE id = ?', [id]);
}

function reorderTodos(todoIds) {
  todoIds.forEach((id, i) => {
    run('UPDATE todos SET sort_order = ? WHERE id = ?', [i, id]);
  });
}

// --- Subtasks ---
function getSubtasks(todoId) {
  return query('SELECT * FROM subtasks WHERE todo_id = ? ORDER BY id ASC', [todoId]).map(r => ({
    ...r,
    completed: !!r.completed
  }));
}

function createSubtask(id, todoId, text) {
  run('INSERT INTO subtasks (id, todo_id, text, completed) VALUES (?, ?, ?, 0)', [id, todoId, text]);
  return get('SELECT * FROM subtasks WHERE id = ?', [id]);
}

function updateSubtask(id, fields) {
  const sets = [];
  const vals = [];
  if (fields.text !== undefined) { sets.push('text = ?'); vals.push(fields.text); }
  if (fields.completed !== undefined) { sets.push('completed = ?'); vals.push(fields.completed ? 1 : 0); }
  if (sets.length === 0) return get('SELECT * FROM subtasks WHERE id = ?', [id]);
  vals.push(id);
  run(`UPDATE subtasks SET ${sets.join(', ')} WHERE id = ?`, vals);
  return get('SELECT * FROM subtasks WHERE id = ?', [id]);
}

function deleteSubtask(id) {
  run('DELETE FROM subtasks WHERE id = ?', [id]);
}

// --- Export / Import ---
function exportAll(userId) {
  const lists = getLists(userId);
  const data = { lists: [] };
  lists.forEach(list => {
    const todos = getTodos(list.id).map(t => ({
      ...t,
      subtasks: getSubtasks(t.id)
    }));
    data.lists.push({ ...list, todos });
  });
  return data;
}

function importAll(data, userId) {
  run('DELETE FROM subtasks WHERE todo_id IN (SELECT id FROM todos WHERE list_id IN (SELECT id FROM lists WHERE user_id = ?))', [userId]);
  run('DELETE FROM todos WHERE list_id IN (SELECT id FROM lists WHERE user_id = ?)', [userId]);
  run('DELETE FROM lists WHERE user_id = ?', [userId]);

  for (const list of data.lists || []) {
    run('INSERT INTO lists (id, name, user_id, created_at) VALUES (?, ?, ?, ?)',
      [list.id, list.name, userId, list.created_at || Date.now()]);
    for (const todo of list.todos || []) {
      run('INSERT INTO todos (id, list_id, text, completed, category, tags, due_date, notes, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [todo.id, list.id, todo.text, todo.completed ? 1 : 0, todo.category || 'other',
         JSON.stringify(todo.tags || []), todo.due_date || '', todo.notes || '',
         todo.sort_order || 0, todo.created_at || Date.now()]);
      for (const sub of todo.subtasks || []) {
        run('INSERT INTO subtasks (id, todo_id, text, completed) VALUES (?, ?, ?, ?)',
          [sub.id, todo.id, sub.text, sub.completed ? 1 : 0]);
      }
    }
  }
  saveDb();
}

// --- Helpers ---
function parseTodo(row) {
  return {
    ...row,
    completed: !!row.completed,
    tags: JSON.parse(row.tags || '[]')
  };
}

module.exports = {
  initDatabase,
  createUser, getUserByUsername, getUserById,
  getLists, getList, createList, deleteList,
  getTodos, getTodo, createTodo, updateTodo, deleteTodo, reorderTodos,
  getSubtasks, createSubtask, updateSubtask, deleteSubtask,
  exportAll, importAll,
  backupDb, restoreFromBackup, listBackups, latestBackupPath, DB_PATH, BACKUP_DIR
};

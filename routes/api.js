const express = require('express');
const router = express.Router();
const db = require('../database');

// Helper to generate IDs
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ==================== LISTS ====================
router.get('/lists', (req, res) => {
  const lists = db.getLists(req.userId);
  res.json(lists);
});

router.post('/lists', (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Name is required' });
  const list = db.createList(genId(), name.trim(), req.userId);
  res.status(201).json(list);
});

router.delete('/lists/:id', (req, res) => {
  const list = db.getList(req.params.id, req.userId);
  if (!list) return res.status(404).json({ error: 'List not found' });
  db.deleteList(req.params.id, req.userId);
  res.json({ success: true });
});

// ==================== TODOS ====================
router.get('/lists/:listId/todos', (req, res) => {
  const list = db.getList(req.params.listId, req.userId);
  if (!list) return res.status(404).json({ error: 'List not found' });
  const todos = db.getTodos(req.params.listId);
  const result = todos.map(t => ({
    ...t,
    subtasks: db.getSubtasks(t.id)
  }));
  res.json(result);
});

router.post('/todos', (req, res) => {
  const { list_id, text, category, tags, due_date, notes } = req.body;
  if (!list_id || !text || !text.trim()) return res.status(400).json({ error: 'List ID and text are required' });
  const list = db.getList(list_id, req.userId);
  if (!list) return res.status(404).json({ error: 'List not found' });
  const todos = db.getTodos(list_id);
  const todo = db.createTodo(genId(), list_id, text.trim(), category || 'other', tags || [], due_date || '', notes || '', todos.length);
  res.status(201).json({ ...todo, subtasks: [] });
});

router.put('/todos/:id', (req, res) => {
  const existing = db.getTodo(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Todo not found' });
  const todo = db.updateTodo(req.params.id, req.body);
  res.json({ ...todo, subtasks: db.getSubtasks(todo.id) });
});

router.delete('/todos/:id', (req, res) => {
  const existing = db.getTodo(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Todo not found' });
  db.deleteTodo(req.params.id);
  res.json({ success: true });
});

router.put('/todos/reorder', (req, res) => {
  const { todo_ids } = req.body;
  if (!Array.isArray(todo_ids)) return res.status(400).json({ error: 'todo_ids array required' });
  db.reorderTodos(todo_ids);
  res.json({ success: true });
});

// ==================== SUBTASKS ====================
router.post('/todos/:todoId/subtasks', (req, res) => {
  const todo = db.getTodo(req.params.todoId);
  if (!todo) return res.status(404).json({ error: 'Todo not found' });
  const { text } = req.body;
  if (!text || !text.trim()) return res.status(400).json({ error: 'Text is required' });
  const subtask = db.createSubtask(genId(), req.params.todoId, text.trim());
  res.status(201).json(subtask);
});

router.put('/subtasks/:id', (req, res) => {
  const subtask = db.updateSubtask(req.params.id, req.body);
  if (!subtask) return res.status(404).json({ error: 'Subtask not found' });
  res.json(subtask);
});

router.delete('/subtasks/:id', (req, res) => {
  db.deleteSubtask(req.params.id);
  res.json({ success: true });
});

// ==================== BACKUP ====================
router.get('/backup', (req, res) => {
  const backups = db.listBackups();
  res.json({ backups });
});

router.post('/backup', (req, res) => {
  const name = db.backupDb();
  if (name) {
    res.json({ success: true, backup: name });
  } else {
    res.status(500).json({ error: 'Backup failed' });
  }
});

router.get('/backup/download', (req, res) => {
  if (!require('fs').existsSync(db.DB_PATH)) {
    return res.status(404).json({ error: 'No database file' });
  }
  res.download(db.DB_PATH, `todo-backup-${new Date().toISOString().slice(0,10)}.db`);
});

router.post('/backup/restore', (req, res) => {
  const { name } = req.body || {};
  const ok = db.restoreFromBackup(name || null);
  if (ok) {
    // Reinitialize the in-memory database from the restored file
    const { initDatabase } = require('../database');
    initDatabase().then(() => {
      res.json({ success: true });
    }).catch(err => {
      // If full init fails, at least the file is restored; restart needed
      res.json({ success: true, warning: 'Restart server to complete recovery' });
    });
  } else {
    res.status(400).json({ error: 'No backup found to restore' });
  }
});

// ==================== EXPORT / IMPORT ====================
router.get('/export', (req, res) => {
  const data = db.exportAll(req.userId);
  res.json(data);
});

router.post('/import', (req, res) => {
  const data = req.body;
  if (!data || !data.lists) return res.status(400).json({ error: 'Invalid import data' });
  try {
    db.importAll(data, req.userId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Import failed: ' + err.message });
  }
});

module.exports = router;

const express = require('express');
const path = require('path');
const cors = require('cors');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Health check (used by Render)
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));



// Auth routes (unprotected)
const auth = require('./routes/auth');
app.use('/auth', auth.router);

// API routes (protected by JWT)
const apiRoutes = require('./routes/api');
app.use('/api', auth.authMiddleware, apiRoutes);

// Serve index.html for all other routes (SPA fallback)
app.get('/{*path}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Initialize database then start server
db.initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`Todo app running at http://localhost:${PORT}`);
  });
}).catch(err => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});

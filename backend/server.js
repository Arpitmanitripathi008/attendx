const path = require('path');
const express = require('express');
const session = require('express-session');

const config = require('./config/env');
const { getDb } = require('./database/db');
const { seedDatabase } = require('./database/seed');
const SqliteSessionStore = require('./middleware/sessionStore');
const errorHandler = require('./middleware/errorHandler');

const authRoutes = require('./routes/authRoutes');
const studentRoutes = require('./routes/studentRoutes');
const professorRoutes = require('./routes/professorRoutes');
const adminRoutes = require('./routes/adminRoutes');

function createApp(customDbPath) {
  const db = getDb(customDbPath);
  // Seed demo accounts automatically if database is empty
  seedDatabase(db, { force: false });

  const app = express();

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.use(
    session({
      name: 'attendx.sid',
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      store: new SqliteSessionStore(db),
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: false, // Local HTTP prototype; set true behind HTTPS in production
        maxAge: 1000 * 60 * 60 * 12, // 12 hours
      },
    })
  );

  // Health check endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ success: true, service: 'AttendX API', timestamp: new Date().toISOString() });
  });

  // REST API routes
  app.use('/api/auth', authRoutes);
  app.use('/api/student', studentRoutes);
  app.use('/api/professor', professorRoutes);
  app.use('/api/admin', adminRoutes);

  // Return JSON 404 for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      code: 'ENDPOINT_NOT_FOUND',
      message: 'API endpoint not found.',
    });
  });

  // Serve vendor libraries installed in node_modules for offline-safe frontend usage
  app.use(
    '/vendor/html5-qrcode',
    express.static(path.resolve(__dirname, '../node_modules/html5-qrcode'))
  );
  app.use(
    '/vendor/lucide',
    express.static(path.resolve(__dirname, '../node_modules/lucide/dist/umd'))
  );

  // Serve plain HTML/CSS/JS frontend
  const frontendDir = path.resolve(__dirname, '../frontend');
  app.use(express.static(frontendDir));

  // Global error handler
  app.use(errorHandler);

  return app;
}

if (require.main === module) {
  const app = createApp();
  app.listen(config.port, () => {
    console.log(`AttendX server running at http://localhost:${config.port}`);
  });
}

module.exports = { createApp };

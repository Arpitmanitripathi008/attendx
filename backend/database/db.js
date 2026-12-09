const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('../config/env');

let dbInstance = null;

/**
 * Opens (or returns the singleton) SQLite database connection
 * and ensures foreign keys and schema tables exist.
 */
function getDb(customDbPath) {
  if (dbInstance && !customDbPath) {
    return dbInstance;
  }

  const targetPath = customDbPath || config.dbPath;
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (dbInstance && customDbPath) {
    dbInstance.close();
    dbInstance = null;
  }

  const db = new Database(targetPath);
  // Enforce relational integrity and use WAL mode for safe concurrent reads/writes
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');

  const schemaPath = path.resolve(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);

  dbInstance = db;
  return db;
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

module.exports = {
  getDb,
  closeDb,
};

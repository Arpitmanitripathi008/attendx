const session = require('express-session');

/**
 * Simple persistent SQLite session store for express-session.
 * Stores session JSON in the `http_sessions` table so logins survive server restarts.
 */
class SqliteSessionStore extends session.Store {
  constructor(db) {
    super();
    this.db = db;
    this.pruneExpired();
  }

  pruneExpired() {
    const now = Date.now();
    this.db.prepare('DELETE FROM http_sessions WHERE expired < ?').run(now);
  }

  get(sid, callback) {
    try {
      const row = this.db
        .prepare('SELECT sess, expired FROM http_sessions WHERE sid = ?')
        .get(sid);

      if (!row) {
        return callback(null, null);
      }

      if (row.expired < Date.now()) {
        this.destroy(sid, () => callback(null, null));
        return;
      }

      const data = JSON.parse(row.sess);
      return callback(null, data);
    } catch (err) {
      return callback(err);
    }
  }

  set(sid, sessData, callback) {
    try {
      const maxAge = sessData.cookie && sessData.cookie.maxAge ? sessData.cookie.maxAge : 86400000;
      const expired = Date.now() + maxAge;
      const sessJson = JSON.stringify(sessData);

      this.db
        .prepare(
          `INSERT INTO http_sessions (sid, sess, expired)
           VALUES (?, ?, ?)
           ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired`
        )
        .run(sid, sessJson, expired);

      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      this.db.prepare('DELETE FROM http_sessions WHERE sid = ?').run(sid);
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  touch(sid, sessData, callback) {
    this.set(sid, sessData, callback);
  }
}

module.exports = SqliteSessionStore;

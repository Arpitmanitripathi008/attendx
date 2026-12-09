const path = require('path');
const dotenv = require('dotenv');

// Load environment variables from .env file in project root
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const config = {
  port: parseInt(process.env.PORT, 10) || 3000,
  sessionSecret: process.env.SESSION_SECRET || 'attendx-fallback-dev-secret',
  dbPath: process.env.DB_PATH
    ? path.resolve(__dirname, '../../', process.env.DB_PATH)
    : path.resolve(__dirname, '../database/attendx.db'),
  qrRefreshSeconds: parseInt(process.env.QR_REFRESH_SECONDS, 10) || 20,
  qrExpirySeconds: parseInt(process.env.QR_EXPIRY_SECONDS, 10) || 25,
  nodeEnv: process.env.NODE_ENV || 'development',
};

module.exports = config;

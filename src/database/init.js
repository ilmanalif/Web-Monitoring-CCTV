const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
require('dotenv').config();

let pool = null;

/**
 * Initialize the database connection pool and create tables if needed.
 */
async function initDatabase() {
  // First, connect without specifying a database to create it if needed
  const tempConn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  });

  const dbName = process.env.DB_NAME || 'webmonitorcctv';
  await tempConn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await tempConn.end();

  // Create the connection pool
  pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: dbName,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  });

  // Create tables
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(50) NOT NULL UNIQUE,
      password VARCHAR(255) NOT NULL,
      display_name VARCHAR(100) DEFAULT '',
      role ENUM('admin', 'user') NOT NULL DEFAULT 'user',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cameras (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(100) NOT NULL DEFAULT 'Unnamed Camera',
      ip VARCHAR(45) NOT NULL,
      onvif_port INT DEFAULT 80,
      onvif_username VARCHAR(100) DEFAULT '',
      onvif_password VARCHAR(100) DEFAULT '',
      rtsp_url VARCHAR(500) DEFAULT '',
      manufacturer VARCHAR(100) DEFAULT '',
      model VARCHAR(100) DEFAULT '',
      firmware VARCHAR(100) DEFAULT '',
      ptz_supported TINYINT(1) DEFAULT 0,
      status ENUM('online', 'offline', 'unknown') DEFAULT 'unknown',
      discovered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY unique_camera (ip, onvif_port, rtsp_url(100))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // Seed default admin user if no users exist
  const [users] = await pool.query('SELECT COUNT(*) as count FROM users');
  if (users[0].count === 0) {
    const hashedPass = await bcrypt.hash(process.env.DEFAULT_ADMIN_PASS || 'admin123', 10);
    await pool.query(
      'INSERT INTO users (username, password, display_name, role) VALUES (?, ?, ?, ?)',
      [process.env.DEFAULT_ADMIN_USER || 'admin', hashedPass, 'Administrator', 'admin']
    );
    console.log('✅ Default admin account created (admin / admin123)');
  }

  console.log('✅ Database initialized successfully');
  return pool;
}

/**
 * Get the database connection pool.
 */
function getPool() {
  if (!pool) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return pool;
}

module.exports = { initDatabase, getPool };

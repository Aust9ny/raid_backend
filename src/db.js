// backend/src/db.js
const mysql = require('mysql2/promise');

let dbPool;

async function initializeDbPool() {
  if (dbPool) return dbPool;

  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    "charset" : 'utf8mb4',
  });
  
  await pool.query('SELECT 1');
  dbPool = pool;

  console.log(` DB Connection: Connected to ${process.env.DB_DATABASE}`);
  return dbPool;
}

function getDbPool() {
  return dbPool;
}

module.exports = { initializeDbPool, getDbPool };

import pg from "pg";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, ".env") });

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Connection pool optimization
  max: 10,                    // Maximum connections in pool
  idleTimeoutMillis: 30000,   // Close idle connections after 30s
  connectionTimeoutMillis: 10000, // Timeout for new connections
  // SSL for Neon
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

// Warm up connection pool on startup
pool.connect().then(client => {
  console.log('Database pool connected');
  client.release();
}).catch(err => {
  console.error('Database connection error:', err.message);
});

// Simple helper for queries
export async function query(text, params) {
  const res = await pool.query(text, params);
  return res;
}

export default pool;

import { randomBytes } from 'node:crypto';
import { hashPassword } from './auth.js';
import { applySchema, closePool, db } from './db.js';

/**
 * The first account of a new college. Everything else is done on screen by this administrator,
 * so the command refuses to run once there is one.
 *   npm run create-admin -- "Full Name" name@college.edu ADM-001
 */
const [name, email, collegeId] = process.argv.slice(2);
try {
  if (!name || !email?.includes('@') || !collegeId) throw new Error('Usage: npm run create-admin -- "Full Name" name@college.edu ADM-001');
  await applySchema();
  if (await db.one("SELECT 1 AS ok FROM users WHERE role = 'admin'")) throw new Error('This database already has an administrator. Sign in and add accounts there.');
  const password = randomBytes(9).toString('base64url');
  await db.insert("INSERT INTO users (full_name, email, institutional_id, password_hash, role, must_change_password) VALUES (?, ?, ?, ?, 'admin', TRUE)", [name, email.toLowerCase(), collegeId, hashPassword(password)]);
  console.log(`Administrator created. Sign in as ${email.toLowerCase()} with this password. You then choose your own:\n\n  ${password}\n`);
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await closePool();
}

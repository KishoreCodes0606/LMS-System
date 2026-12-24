import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');

function resolveFromServer(value: string): string {
  return path.isAbsolute(value) ? value : path.resolve(serverRoot, value);
}

/** Without a secret of its own, each installation makes one. A secret that stands in the code protects nobody. */
function signInSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const file = resolveFromServer(process.env.SECRET_FILE ?? '.secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString('base64url'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  // Only this computer. In a container it is 0.0.0.0, and Docker decides who may connect.
  host: process.env.HOST ?? '127.0.0.1',
  // The Wi-Fi mode has its own port, so it can run beside the development server.
  lanPort: Number(process.env.LAN_PORT) || 4443,
  // A container does not know the address phones use, so it has to be told.
  publicAddress: process.env.PUBLIC_ADDRESS,
  publicPort: Number(process.env.PUBLIC_PORT) || Number(process.env.LAN_PORT) || 4443,
  certDir: resolveFromServer(process.env.CERT_DIR ?? './certs'),
  // A real certificate, when there is one, replaces the one this computer makes.
  tlsCertFile: process.env.TLS_CERT_FILE,
  tlsKeyFile: process.env.TLS_KEY_FILE,
  jwtSecret: signInSecret(),
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn',
  webDir: resolveFromServer(process.env.WEB_DIR ?? '../client/dist'),
  uploadDir: resolveFromServer(process.env.UPLOAD_DIR ?? './uploads'),
  aiServiceUrl: (process.env.AI_SERVICE_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, ''),
  // Multiplies every waiting time for the AI service. Node.js itself gives up after five minutes.
  aiPatience: Math.min(4, Math.max(1, Number(process.env.AI_PATIENCE) || 1)),
  aiAtOnce: Number(process.env.AI_AT_ONCE) || 2,
  aiInTenMinutes: Number(process.env.AI_IN_TEN_MINUTES) || 40,
  databasePool: Number(process.env.DATABASE_POOL) || 20,
  passwordThreads: Number(process.env.PASSWORD_THREADS) || 4,
  aiServiceKey: process.env.AI_SERVICE_KEY ?? 'smartlearn-dev-key',
  tokenTtlSeconds: 60 * 60 * 12,
};

fs.mkdirSync(config.uploadDir, { recursive: true });

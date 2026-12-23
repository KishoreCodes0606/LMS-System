import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');

function resolveFromServer(value: string): string {
  return path.isAbsolute(value) ? value : path.resolve(serverRoot, value);
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  // The Wi-Fi mode has its own port, so it can run beside the development server.
  lanPort: Number(process.env.LAN_PORT) || 4443,
  certDir: resolveFromServer(process.env.CERT_DIR ?? './certs'),
  // A real certificate, when there is one, replaces the one this computer makes.
  tlsCertFile: process.env.TLS_CERT_FILE,
  tlsKeyFile: process.env.TLS_KEY_FILE,
  jwtSecret: process.env.JWT_SECRET ?? 'smartlearn-dev-secret',
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn',
  webDir: resolveFromServer(process.env.WEB_DIR ?? '../client/dist'),
  uploadDir: resolveFromServer(process.env.UPLOAD_DIR ?? './uploads'),
  aiServiceUrl: (process.env.AI_SERVICE_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, ''),
  aiServiceKey: process.env.AI_SERVICE_KEY ?? 'smartlearn-dev-key',
  tokenTtlSeconds: 60 * 60 * 12,
};

fs.mkdirSync(config.uploadDir, { recursive: true });

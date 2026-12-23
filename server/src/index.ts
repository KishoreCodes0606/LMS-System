import os from 'node:os';
import { createApp } from './app.js';
import { config } from './config.js';

// Only this computer can connect unless the server is started with --lan.
const lan = process.argv.includes('--lan');
if (lan && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24)) {
  console.error('Set JWT_SECRET in server/.env to a private value of at least 24 characters before opening the app to your network.');
  process.exit(1);
}

const app = await createApp();

app.listen(config.port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  const target = new URL(config.databaseUrl);
  console.log(`SmartLearn API listening on http://127.0.0.1:${config.port}`);
  if (lan) {
    const addresses = Object.values(os.networkInterfaces())
      .flat()
      .filter((item) => item && item.family === 'IPv4' && !item.internal)
      .map((item) => `http://${item!.address}:${config.port}`);
    console.log(`Open on phones on the same Wi-Fi: ${addresses.join('  or  ')}`);
  }
  console.log(`Database: PostgreSQL ${target.hostname}:${target.port}${target.pathname}`);
});

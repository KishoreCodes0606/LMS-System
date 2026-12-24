import fs from 'node:fs';
import { createApp } from './app.js';
import { config } from './config.js';
import { lanCertificate } from './services/certificate.js';
import { createLanServer, localAddresses, mainAddress } from './services/lan.js';

// Only this computer can connect unless the server is started with --lan.
const lan = process.argv.includes('--lan');
if (lan && config.jwtSecret.length < 24) {
  console.error('JWT_SECRET in server/.env is too short. Remove it, or set at least 24 characters, before opening the app to your network.');
  process.exit(1);
}

/** Pages ask again every few seconds. Longer than their pause, so that a connection is not closed under a request. */
const keepOpen = (server: { keepAliveTimeout: number; headersTimeout: number }) => {
  server.keepAliveTimeout = 75_000;
  server.headersTimeout = 80_000;
};

const app = await createApp();
const target = new URL(config.databaseUrl);
const database = `Database: PostgreSQL ${target.hostname}:${target.port}${target.pathname}`;

if (lan) {
  const own = Boolean(config.tlsCertFile && config.tlsKeyFile);
  const certificate = own
    ? { cert: fs.readFileSync(config.tlsCertFile!, 'utf8'), key: fs.readFileSync(config.tlsKeyFile!, 'utf8') }
    : await lanCertificate(config.certDir, config.publicAddress ? [config.publicAddress, '127.0.0.1'] : localAddresses());
  const server = createLanServer(app, certificate);
  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${config.lanPort} is in use. Set LAN_PORT in server/.env to another one.` : err.message);
    process.exit(1);
  });
  server.listen(config.lanPort, '0.0.0.0', async () => {
    const address = config.publicAddress ?? (await mainAddress()) ?? 'this-computer';
    console.log(`SmartLearn is open to your Wi-Fi. On a phone, open: https://${address}:${config.publicPort}`);
    if (!own) {
      console.log('The phone warns once that the connection is not private, because this computer made its own certificate.');
      console.log('Android: Advanced, then Proceed. iPhone: Show Details, then visit this website.');
    }
    console.log('Anyone on this network can reach the sign-in page. Press Ctrl+C to stop.');
    console.log(database);
  });
} else {
  const server = app.listen(config.port, config.host, () => {
    console.log(`SmartLearn API listening on http://${config.host}:${config.port}`);
    console.log(database);
  });
  keepOpen(server);
}

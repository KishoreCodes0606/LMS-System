import { createApp } from './app.js';
import { config } from './config.js';

const app = await createApp();

app.listen(config.port, '127.0.0.1', () => {
  const target = new URL(config.databaseUrl);
  console.log(`SmartLearn API listening on http://127.0.0.1:${config.port}`);
  console.log(`Database: PostgreSQL ${target.hostname}:${target.port}${target.pathname}`);
});

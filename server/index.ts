import { ensureDataDirs, openDatabase } from './db.js';
import { seedDemoIfEmpty } from './seed.js';
import { createApp } from './app.js';
import { getEnvSecretWarning } from './crypto.js';
import { APP_CONFIG } from '../shared/config.js';

const PORT = Number(process.env.PORT || 3000);
const AUTO_SEED = process.env.AUTO_SEED_DEMO !== 'false';

ensureDataDirs();
const db = openDatabase();

if (AUTO_SEED) {
  const seeded = seedDemoIfEmpty(db);
  if (seeded) {
    console.log(`[${APP_CONFIG.name}] Seeded 62-flat fictional demo association (password: demo).`);
  }
}

const warn = getEnvSecretWarning();
if (warn) console.warn(`[SECURITY WARNING] ${warn}`);

const app = createApp(db);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`[${APP_CONFIG.name}] Listening on http://0.0.0.0:${PORT}`);
});

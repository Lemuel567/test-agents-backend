// Starts the server.
import { createApp } from './app.js';
import { isLoopback, loadEnvFile, readConfig } from './config.js';
import { openDatabase } from './db.js';
import { createQueue } from './queue.js';

function start() {
  loadEnvFile();
  const config = readConfig();
  if (config.allowLocalSites && !isLoopback(config.host)) {
    throw new Error('Checking local sites lets everyone who can open SENTINEL look into your network. Remove ALLOW_LOCAL_SITES, or set HOST=127.0.0.1.');
  }
  const db = openDatabase(config.dataDir);
  const queue = createQueue({ db, config });
  const app = createApp({ config, db, queue });
  const server = app.listen(config.port, config.host, (err) => {
    if (err) {
      console.error(err.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Stop the other program, or set another PORT.` : `The server could not start: ${err.message}`);
      process.exit(1);
    }
    const { port } = server.address();
    console.log(`SENTINEL is running at ${config.publicUrl?.origin ?? `http://${isLoopback(config.host) ? 'localhost' : config.host}:${port}`}`);
    if (!config.frontendDir) console.log('The frontend has not been built yet, so only the API answers. See the README.');
    if (config.ownerEmail && !db.userByEmail(config.ownerEmail)) console.warn('Warning: OWNER_EMAIL is set, but nobody has an account with this address yet. Make it now, before someone else does.');
    if (config.losesData) console.warn('Warning: no volume is attached to this service, so all accounts and reports are gone after the next update. Attach one with the mount path /data.');
    if (!config.isPrivate) console.log(`Checks: ${config.maxRunning} at a time, with ${config.checkMemory} MB of memory each. Uploads: up to ${config.maxUpload / 1024 / 1024} MB.`);
    if (config.allowLocalSites) console.log('Sites on this computer and in the local network can be checked.');
    if (!isLoopback(config.host) && config.publicUrl?.protocol !== 'https:') console.warn('Warning: people reach this server without HTTPS, so passwords travel unprotected. Put it behind a proxy with HTTPS and set PUBLIC_URL.');
  });
  // A large upload on a slow connection takes a while.
  server.requestTimeout = 15 * 60_000;

  let isStopping = false;
  const stop = () => {
    if (isStopping) return;
    isStopping = true;
    queue.close();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    server.closeAllConnections();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

try {
  start();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

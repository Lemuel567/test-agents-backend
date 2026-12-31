// Starts the server.
import { createAi } from './ai/service.js';
import { createApp } from './app.js';
import { isLoopback, loadEnvFile, readConfig } from './config.js';
import { openDatabase } from './db.js';
import { createQueue } from './queue.js';

async function start() {
  loadEnvFile();
  const config = readConfig();
  if (config.allowLocalSites && !isLoopback(config.host)) {
    throw new Error('Checking local sites lets everyone who can open SENTINEL look into your network. Remove ALLOW_LOCAL_SITES, or set HOST=127.0.0.1.');
  }
  const db = await openDatabase(config);
  const ai = config.ai && createAi(config.ai);
  const queue = await createQueue({ db, config, ai });
  const app = createApp({ config, db, queue, ai });
  const hasOwner = !config.ownerEmail || (await db.userByEmail(config.ownerEmail));
  const server = app.listen(config.port, config.host, (err) => {
    if (err) {
      console.error(err.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Stop the other program, or set another PORT.` : `The server could not start: ${err.message}`);
      process.exit(1);
    }
    const { port } = server.address();
    console.log(`SENTINEL is running at ${config.publicUrl?.origin ?? `http://${isLoopback(config.host) ? 'localhost' : config.host}:${port}`}`);
    if (config.publicUrl) console.log(`It listens at ${config.host}, port ${port}.`); // For hosting companies that look for it there
    if (!config.frontendDir) console.log('The frontend has not been built yet, so only the API answers. See the README.');
    if (!hasOwner) console.warn('Warning: OWNER_EMAIL is set, but nobody has an account with this address yet. Make it now, before someone else does.');
    if (!config.isPrivate) console.log(`Checks: ${config.maxRunning} at a time, with ${config.checkMemory} MB of memory each. Uploads: up to ${config.maxUpload / 1024 / 1024} MB.`);
    if (config.ai) console.log(`Apps can be read by ${config.ai.place === 'internet' ? `an AI model of ${config.ai.name}` : config.ai.name} (${config.ai.models[0]}), if the person who hands them in allows it.`);
    if (config.ai && !config.ai.everyone && !config.ownerEmail) console.warn('Warning: only the owner may use the AI model, and there is no owner yet. Set OWNER_EMAIL.');
    if (config.allowLocalSites) console.log('Sites on this computer and in the local network can be checked.');
    if (!isLoopback(config.host) && !config.isSecure) console.warn('Warning: people reach this server without HTTPS, so passwords travel unprotected. Put it behind a proxy with HTTPS and set PUBLIC_URL.');
  });
  // A large upload on a slow connection takes a while.
  server.requestTimeout = 15 * 60_000;

  let isStopping = false;
  const stop = async () => {
    if (isStopping) return;
    isStopping = true;
    setTimeout(() => process.exit(1), 15_000).unref(); // An outside database that does not answer should not hold it up.
    server.close();
    server.closeAllConnections();
    await queue.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

start().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

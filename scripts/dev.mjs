import { spawn } from 'node:child_process';

console.log('Orbit local dev: initializing local D1 database...');

const init = spawn('npm', ['run', 'db:init:local'], {
  stdio: 'inherit',
  shell: true,
});

init.on('exit', (code) => {
  if (code !== 0) {
    console.warn(`Warning: local D1 init exited with code ${code}. Continuing startup...`);
  }

  console.log('\nStarting Cloudflare Worker (http://127.0.0.1:8787) and Next.js (http://localhost:3000)...\n');

  const worker = spawn('npm', ['run', 'dev:worker'], {
    stdio: 'inherit',
    shell: true,
  });

  const client = spawn('npm', ['run', 'dev:client'], {
    stdio: 'inherit',
    shell: true,
  });

  const shutdown = () => {
    worker.kill('SIGTERM');
    client.kill('SIGTERM');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  worker.on('exit', (workerCode) => {
    if (workerCode && workerCode !== 0) {
      console.error(`Worker exited with code ${workerCode}`);
      client.kill('SIGTERM');
      process.exit(workerCode);
    }
  });

  client.on('exit', (clientCode) => {
    if (clientCode && clientCode !== 0) {
      console.error(`Next.js client exited with code ${clientCode}`);
      worker.kill('SIGTERM');
      process.exit(clientCode);
    }
  });
});

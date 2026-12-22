// Run an external tool without a shell (no injection), capture output, enforce a timeout.
import { spawn } from 'node:child_process';

export function which(bin) {
  // Cheap existence check: rely on spawn failing with ENOENT rather than shelling out.
  return bin;
}

export function run(bin, args, { timeoutMs = 120000, cwd, maxBuffer = 32 * 1024 * 1024, env } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { cwd, env: env || process.env });
    } catch (err) {
      resolve({ ok: false, missing: err.code === 'ENOENT', code: null, stdout: '', stderr: String(err.message || err) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let killed = false;
    let over = false;
    const timer = setTimeout(() => {
      killed = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      if (stdout.length < maxBuffer) stdout += d.toString();
      else over = true;
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < maxBuffer) stderr += d.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, missing: err.code === 'ENOENT', code: null, stdout, stderr: String(err.message || err) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, stdout, stderr, killed, truncated: over });
    });
  });
}

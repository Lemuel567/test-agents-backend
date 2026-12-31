// Sends a question to a model nearby and waits as long as it takes.
// The usual fetch() gives up after five minutes of silence, and a model on a normal computer can read a large app for longer than that.
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';

export const patientFetch = (address, { method, headers, body, signal }) => new Promise((resolve, reject) => {
  const { request } = address.startsWith('https:') ? https : http;
  const req = request(address, { method, headers: { ...headers, 'content-length': Buffer.byteLength(body) }, signal }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400) {
      res.destroy();
      reject(new Error('The service sent the question on to another address.'));
      return;
    }
    resolve(new Response(Readable.toWeb(res), { status: res.statusCode, headers: Object.entries(res.headers).filter(([, value]) => typeof value === 'string') }));
  });
  req.on('error', reject);
  req.end(body);
});

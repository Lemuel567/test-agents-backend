// Starts a real browser for the live-page checks, when one is installed. All its traffic goes through the guard proxy.
import { startGuardProxy } from './net.js';

const ARGS = ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-background-networking', '--mute-audio'];

export async function startBrowser({ allowLocal = false } = {}) {
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    return { browser: null, why: 'The browser part of SENTINEL is not installed' };
  }
  const proxy = await startGuardProxy({ allowLocal });
  const options = { headless: true, proxy: { server: proxy.url }, args: ARGS, chromiumSandbox: process.env.SENTINEL_BROWSER_NO_SANDBOX !== '1', timeout: 20_000 };
  const own = process.env.SENTINEL_BROWSER;
  // First Playwright's own browser, then Chrome or Edge if the computer has them.
  let last;
  for (const way of own ? [{ executablePath: own }] : [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      const browser = await chromium.launch({ ...options, ...way });
      return {
        browser,
        async close() {
          await browser.close().catch(() => {});
          await proxy.close();
        },
      };
    } catch (err) {
      last = err;
    }
  }
  await proxy.close();
  const text = String(last?.message ?? '');
  const isSandbox = /sandbox/i.test(text) && !/doesn't exist|not found/i.test(text);
  if (isSandbox || own) console.error('The browser could not start:', text.split('\n')[0]);
  return { browser: null, why: isSandbox ? "The browser could not start safely on this computer (see the README, under \"Browser checks\")" : 'No browser was found on the computer that runs SENTINEL' };
}

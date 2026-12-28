import { pathToFileURL } from 'node:url';

// A real launch catches missing shared libraries and sandbox failures before containers start.
export async function checkChromium(chromium, log = console) {
  let browser;
  try {
    browser = await chromium.launch({ headless: true, chromiumSandbox: true, timeout: 15000 });
    const page = await browser.newPage();
    await page.close();
    log.log('Chromium preflight: PASS (sandbox enabled)');
    return true;
  } catch (error) {
    const details = String(error?.message ?? error).replace(/\x1b\[[0-9;]*m/g, '');
    log.error('Chromium preflight: FAIL (sandbox remains enabled).');
    const libraries = new Set([...details.matchAll(/(?:error while loading shared libraries:\s*([^\s:]+)|\b([\w.+-]+\.so(?:\.\d+)*)\s*=>\s*not found)/g)].map(match => match[1] ?? match[2]));
    for (const library of libraries) log.error(`Missing shared library: ${library}`);
    log.error(details.slice(0, 12000));
    log.error('Check missing shared libraries and Ubuntu packages in browser-tests/README.md.');
    return false;
  } finally {
    if (browser) await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { chromium } = await import('@playwright/test');
    if (!await checkChromium(chromium)) process.exitCode = 1;
  } catch (error) {
    console.error('Chromium preflight failed:', error.message);
    process.exitCode = 1;
  }
}

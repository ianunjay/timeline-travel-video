// End to end: node test.mjs <Timeline.json> <out.mp4> [year] [seconds]
// SITE=<url> tests a deployed copy, PHONE=1 pretends to be a phone, SHOT=<png> saves a screenshot
import puppeteer from 'puppeteer-core';
import { writeFile } from 'node:fs/promises';
process.env.PORT = '0';
const { server } = await import('./serve.mjs');
const [file, out, year, seconds = '15'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', protocolTimeout: 900000 });
const page = await browser.newPage();
await page.setViewport(process.env.PHONE ? { width: 375, height: 760, isMobile: true, hasTouch: true } : { width: 1280, height: 860 });
if (process.env.PHONE) await page.setUserAgent('Mozilla/5.0 (Linux; Android 15) Chrome Mobile');
page.on('pageerror', e => console.log('PAGE ERROR', e.message));
const t0 = Date.now(), say = m => console.log(`${Math.round((Date.now() - t0) / 1000)}s ${m}`);
const status = () => page.$eval('#status', e => e.textContent);
await page.goto(process.env.SITE || `http://127.0.0.1:${server.address().port}/`);
const log = setInterval(async () => say(await page.evaluate(() => `${document.getElementById('veiltext').textContent} ${document.getElementById('status').textContent}`)), 15000);
const ready = () => page.waitForFunction(() => !document.getElementById('export').disabled && !document.getElementById('transport').hidden, { timeout: 600000 });
await (await page.$('#file')).uploadFile(file);
await page.waitForSelector('#options:not([hidden])');
await ready();
say(`year ${await page.$eval('input[name=year]:checked', e => e.value)} selected, ${await status()}`);
if (year || seconds !== '33') {
  await page.evaluate((y, s) => {
    for (const [n, v] of [['year', y], ['seconds', s]]) if (v) document.querySelector(`input[name=${n}][value="${v}"]`).click();
  }, year, seconds);
}
await page.click('#export');
await page.waitForFunction(() => /ready|cannot|could not|No /i.test(document.getElementById('status').textContent), { timeout: 800000 });
say(await status());
clearInterval(log);
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
const b64 = await page.evaluate(async () => {
  const blob = await (await fetch(document.getElementById('save').href)).blob();
  return new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(blob); });
});
await writeFile(out, Buffer.from(b64, 'base64'));
await browser.close();
server.close();

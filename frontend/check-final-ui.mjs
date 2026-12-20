// Run against the running final Compose stack: node frontend/check-final-ui.mjs
// Optional: PLAYWRIGHT_MODULE, PLAYWRIGHT_CHANNEL, WORKBENCH_URL, WORKBENCH_LOGIN_FILE.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const moduleName = process.env.PLAYWRIGHT_MODULE;
const playwright = await import(moduleName ? pathToFileURL(resolve(moduleName)).href : 'playwright');
const passwords = JSON.parse(await readFile(process.env.WORKBENCH_LOGIN_FILE || new URL('../.final-login.json', import.meta.url), 'utf8'));
const home = process.env.WORKBENCH_URL || 'http://127.0.0.1:28090';
const browser = await playwright.chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true });
const context = await browser.newContext();
const page = await context.newPage();
page.on('pageerror', error => console.error('Page error:', error.message));
const title = '第12周工作台验证 ' + Date.now();

async function login(username) {
  await page.goto(home);
  await page.locator('#login-dialog').waitFor({ state: 'visible' });
  await page.locator('#login-name').fill(username);
  await page.locator('#login-password').fill(passwords[username]);
  await page.locator('#login-form [type=submit]').click();
  await page.locator('#logout').waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#user-select').disabled && document.querySelector('#user-select').value, null, { timeout: 20000 });
  assert.equal(await page.locator('#user-select').isDisabled(), true);
  assert.ok((await context.cookies()).some(cookie => cookie.name === 'courselens_session' && cookie.httpOnly));
  assert.equal(await page.evaluate(() => document.cookie.includes('courselens_session')), false);
}

try {
  await login('week09-user');
  await page.locator('#new-course').waitFor();
  await page.locator('#new-course').click();
  await page.locator('#course-title').fill(title);
  await page.locator('#course-source').fill('tests/week12-workbench.srt');
  await page.locator('#course-form [type=submit]').click();
  await page.getByRole('heading', { name: title, exact: true }).waitFor({ timeout: 30000 });
  console.log('PASS: browser login, HttpOnly cookie, and course creation');
  await page.locator('#notification-bell').click();
  await page.locator('#notifications-view').waitFor({ state: 'visible' });
  const found = page.locator('.message-row').filter({ hasText: title }).first();
  for (let attempt = 0; attempt < 15 && !(await found.isVisible()); attempt++) {
    await page.locator('#message-refresh').click();
    await page.waitForTimeout(2000);
  }
  await found.waitFor({ timeout: 5000 });
  await found.getByRole('button', { name: '标为已读' }).click();
  await found.getByText('已读', { exact: true }).waitFor({ timeout: 10000 });
  console.log('PASS: event notification arrives and can be marked as read');
  await page.locator('[data-nav=statistics]').click();
  await page.locator('#statistics-view').waitFor();
  await page.waitForFunction(() => Number(document.querySelector('#stat-new-courses').textContent) >= 1, null, { timeout: 30000 });
  await page.locator('#statistics-days').selectOption('30');
  await page.locator('.trend-table tbody tr').first().waitFor();
  console.log('PASS: statistics page receives data and renders trend');
  await page.locator('#logout').click();
  await page.locator('#login-dialog').waitFor();
  await login('week09-admin');
  await page.locator('[data-nav=courses]').click();
  await page.waitForFunction(() => !document.querySelector('#new-course').disabled, null, { timeout: 20000 });
  assert.equal(await page.getByRole('heading', { name: title, exact: true }).count(), 0);
  console.log('PASS: administrator has independent workbench data');
  await page.locator('#logout').click();
  await page.locator('#login-dialog').waitFor();
} finally {
  await browser.close();
}

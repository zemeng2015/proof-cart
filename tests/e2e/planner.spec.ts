import {expect, test, type Page} from '@playwright/test';

async function plan(page: Page, query: string, quantity = '1') {
  await page.goto('/plan');
  await page.getByLabel('What are you looking for?').fill(query);
  await page.getByLabel('Quantity per alternative').fill(quantity);
  await page.getByRole('button', {name: 'Find alternatives'}).click();
  await expect(page.getByRole('heading', {name: 'Your considered alternatives.'})).toBeVisible();
}

test('planning derives exact subtotal and opens sourced evidence with keyboard focus restoration', async ({page}, info) => {
  await plan(page, 'cup', '2');
  await expect(page.locator('.proposal-total')).toHaveText('USD 39.998');
  await expect(page.getByRole('heading', {name: 'Your considered alternatives.'})).toBeFocused();
  const trigger = page.getByRole('button', {name: 'Evidence for price', exact: true}).first();
  await trigger.focus(); await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('proof-cart-demo:v1:variant:cup-blue:price')).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Close evidence'})).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.screenshot({path: info.outputPath('planner-desktop.png'), fullPage: true});
  await page.getByRole('link', {name: 'Compare these products'}).click();
  await expect(page.getByRole('heading', {name: 'Your comparison.'})).toBeVisible();
});

test('unknown inventory and rejected budget remain explicit without cart requests', async ({page}) => {
  const writes: string[] = [];
  page.on('request', request => {if (request.method() === 'POST') writes.push(new URL(request.url()).pathname);});
  await plan(page, 'bag');
  await expect(page.getByText('Inventory is unknown. This does not establish stock.')).toBeVisible();
  await page.getByLabel('Maximum merchandise subtotal (optional)').fill('13.99');
  await page.getByRole('button', {name: 'Find alternatives'}).click();
  await expect(page.getByRole('heading', {name: 'No eligible alternatives.'})).toBeVisible();
  await page.getByText(/Why other variants were not selected/).click();
  await expect(page.getByText(/Merchandise subtotal exceeds your budget/)).toBeVisible();
  expect(writes.every(path => ['/plan', '/plan.data'].includes(path))).toBe(true);
  await expect(page.getByRole('button', {name: /checkout|buy now|add to cart/i})).toHaveCount(0);
});

test('hostile descriptions cannot alter proposal prices and phone drawer stays inside viewport', async ({page}, info) => {
  await page.setViewportSize({width: 360, height: 800});
  await plan(page, 'shirt');
  await expect(page.locator('.proposal-total')).toHaveText('USD 24');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', {name: 'Evidence for price', exact: true}).first().click();
  const dialog = page.getByRole('dialog');
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  await page.screenshot({path: info.outputPath('evidence-phone.png'), fullPage: false});
  await dialog.getByRole('button', {name: 'Close evidence'}).click();
});

test('server rejects foreign origins and duplicate or unsupported form fields', async ({request}) => {
  const url = 'http://127.0.0.1:4173/plan';
  expect((await request.post(url, {headers: {Origin: 'https://foreign.example'}, form: {query: 'cup', currency: 'USD'}})).status()).toBe(403);
  for (const body of ['query=cup&currency=USD&quantity=1.5', 'query=cup&query=shirt&currency=USD', 'query=cup&currency=USD&approved=true']) {
    const response = await request.post(url, {headers: {Origin: 'http://127.0.0.1:4173', 'Content-Type': 'application/x-www-form-urlencoded'}, data: body});
    expect(response.status()).toBe(400);
  }
});

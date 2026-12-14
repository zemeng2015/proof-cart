import {expect, test, type Locator, type Page} from '@playwright/test';

const origin = 'http://127.0.0.1:4173';
async function plan(page: Page, term = 'cup') {
  await page.goto('/plan');
  await page.getByLabel('What are you looking for?').fill(term);
  await page.getByRole('button', {name: 'Find alternatives'}).click();
  await expect(page.getByRole('heading', {name: 'Your considered alternatives.'})).toBeFocused();
}
async function postCart(page: Page, body: string) {
  return page.evaluate(async encoded => {
    const response = await fetch('/cart', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: encoded});
    return {status: response.status, text: await response.text()};
  }, body);
}
async function review(page: Page) {
  await plan(page);
  await page.getByRole('button', {name: 'Review Ceramic Cup for cart'}).click();
  await expect(page.getByRole('heading', {name: 'Review your proposed addition'})).toBeVisible();
}
async function keyboardActivate(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate(node => node === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
  await page.keyboard.press('Enter');
}

test('keyboard completes both distinct confirmations and explicitly opens the synthetic link', async ({page}) => {
  let outside = 0;
  await page.route('https://proof-cart.example/**', async route => {
    outside++;
    await route.fulfill({status: 200, contentType: 'text/plain', body: 'Fixture handoff target'});
  });
  await page.goto('/plan');
  await keyboardActivateField();
  async function keyboardActivateField() {
    const query = page.getByLabel('What are you looking for?');
    for (let i = 0; i < 20; i++) {
      if (await query.evaluate(node => node === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(query).toBeFocused();
    await page.keyboard.type('cup');
  }
  await keyboardActivate(page, page.getByRole('button', {name: 'Find alternatives'}));
  await keyboardActivate(page, page.getByRole('button', {name: 'Review Ceramic Cup for cart'}));
  await expect(page.getByRole('heading', {name: 'Review your proposed addition'})).toBeFocused();
  await expect(page.getByRole('link', {name: 'Open fixture checkout'})).toHaveCount(0);
  await keyboardActivate(page, page.getByRole('button', {name: 'Confirm addition to fixture cart'}));
  await expect(page.getByRole('heading', {name: 'Review your updated cart'})).toBeFocused();
  await expect(page.locator('.proposal-total')).toHaveText('USD 19.999');
  await expect(page.getByRole('link', {name: 'Open fixture checkout'})).toHaveCount(0);
  await keyboardActivate(page, page.getByRole('button', {name: 'Confirm checkout handoff'}));
  const link = page.getByRole('link', {name: 'Open fixture checkout'});
  await expect(link).toBeVisible();
  expect(outside).toBe(0);
  await keyboardActivate(page, link);
  await expect(page).toHaveURL(/^https:\/\/proof-cart\.example\//);
  expect(outside).toBe(1);
});

test('a cross-session token and a wrong-action token cannot confirm a cart', async ({page, browser}) => {
  await review(page);
  const token = await page.locator('input[name=token]').inputValue();
  const outsider = await browser.newContext({baseURL: origin});
  try {
    const other = await outsider.newPage();
    await review(other);
    const denied = await postCart(other, 'action=apply&token=' + token);
    expect(denied.status).toBe(409);
  } finally {await outsider.close();}
  const wrong = await postCart(page, 'action=handoff&token=' + token);
  expect(wrong.status).toBe(409);
  await page.getByRole('button', {name: 'Confirm addition to fixture cart'}).click();
  await expect(page.getByRole('heading', {name: 'Review your updated cart'})).toBeVisible();
});

test('cart rejects tampering, duplicate fields and foreign origins', async ({page}) => {
  await review(page);
  const token = await page.locator('input[name=token]').inputValue();
  for (const [body, status] of [
    ['action=apply&token=' + token + '&price=0', 400],
    ['action=apply&token=' + token + '&token=' + token, 400],
    ['action=apply&token=' + '0'.repeat(36), 409],
  ] as const) {
    const response = await postCart(page, body);
    expect(response.status).toBe(status);
  }
  expect((await page.request.post('/cart', {headers: {Origin: 'https://foreign.example'}, form: {action: 'apply', token}})).status()).toBe(403);
});

test('a second submission of the first confirmation cannot add a second line quantity', async ({page}) => {
  await review(page);
  const token = await page.locator('input[name=token]').inputValue();
  const submit = () => postCart(page, 'action=apply&token=' + token);
  const result = await Promise.all([submit(), submit()]);
  expect(result.some(item => item.status === 200)).toBe(true);
  const response = await submit();
  expect(response.status).toBe(200);
  const text = response.text;
  expect(text).toContain('19.999');
  expect(text).not.toContain('39.998');
});

test('unknown inventory prevents opening a cart confirmation', async ({page}) => {
  await plan(page, 'bag');
  await page.getByRole('button', {name: 'Review Canvas Tote Bag for cart'}).click();
  await expect(page.getByRole('heading', {name: 'Cart review stopped'})).toBeVisible();
  await expect(page.getByRole('button', {name: /Confirm/})).toHaveCount(0);
  await expect(page.getByRole('link', {name: /Open fixture checkout/})).toHaveCount(0);
});

test('a completed handoff cannot be replayed to recover a transient checkout URL', async ({page}) => {
  await review(page);
  await page.getByRole('button', {name: 'Confirm addition to fixture cart'}).click();
  await expect(page.getByRole('heading', {name: 'Review your updated cart'})).toBeVisible();
  const token = await page.locator('input[name=token]').inputValue();
  await page.getByRole('button', {name: 'Confirm checkout handoff'}).click();
  await expect(page.getByRole('link', {name: 'Open fixture checkout'})).toBeVisible();
  const replay = await postCart(page, 'action=handoff&token=' + token);
  expect(replay.status).toBe(409);
  expect(replay.text).not.toContain('https://proof-cart.example');
});

test('a read-only cart refresh replaces the checkout confirmation without adding merchandise', async ({page}) => {
  await review(page);
  await page.getByRole('button', {name: 'Confirm addition to fixture cart'}).click();
  await expect(page.getByRole('heading', {name: 'Review your updated cart'})).toBeVisible();
  const previous = await page.locator('input[name=token]').inputValue();
  await page.goto('/cart');
  await page.getByRole('button', {name: 'Review current cart'}).click();
  await expect(page.getByRole('heading', {name: 'Review your updated cart'})).toBeVisible();
  await expect(page.getByRole('list', {name: 'Current cart lines'})).toContainText('Quantity 1');
  await expect(page.locator('.proposal-total')).toHaveText('USD 19.999');
  const replaced = await postCart(page, 'action=handoff&token=' + previous);
  expect(replaced.status).toBe(409);
  await expect(page.getByRole('link', {name: 'Open fixture checkout'})).toHaveCount(0);
  await page.getByRole('button', {name: 'Confirm checkout handoff'}).click();
  await expect(page.getByRole('link', {name: 'Open fixture checkout'})).toBeVisible();
});

import {expect, test} from '@playwright/test';

test.use({javaScriptEnabled: false});

test('native forms complete both confirmations and omit the external checkout referrer', async ({page}) => {
  let externalVisits = 0;
  await page.route('https://proof-cart.example/**', async route => {
    externalVisits++;
    expect(await route.request().headerValue('referer')).toBeNull();
    await route.fulfill({body: 'Synthetic checkout'});
  });
  await page.goto('/plan');
  await page.getByLabel('What are you looking for?').fill('cup');
  await page.getByRole('button', {name: 'Find alternatives'}).click();
  await page.getByRole('button', {name: 'Review Ceramic Cup for cart'}).click();
  await page.getByRole('button', {name: 'Confirm addition to fixture cart'}).click();
  await expect(page.getByRole('heading', {name: 'Review your updated cart'})).toBeVisible();
  await page.getByRole('button', {name: 'Confirm checkout handoff'}).click();
  const link = page.getByRole('link', {name: 'Open fixture checkout'});
  await expect(link).toBeVisible();
  expect(externalVisits).toBe(0);
  await link.click();
  expect(externalVisits).toBe(1);
});

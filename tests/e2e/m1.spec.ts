import {expect, test, type Locator, type Page} from '@playwright/test';

// Traverse the actual sequential focus order, including after client navigation.
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let step = 0; step < 40; step++) {
    if (await target.evaluate(element => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

test('a keyboard shopper follows two sourced cotton alternatives from planning to comparison', async ({page}) => {
  const submissions: {method: string; url: URL}[] = [];
  page.on('request', request => {
    if (!['GET', 'HEAD'].includes(request.method())) {
      submissions.push({method: request.method(), url: new URL(request.url())});
    }
  });

  await page.goto('/');
  await tabTo(page, page.getByRole('link', {name: /Find considered alternatives/}));
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByLabel('What are you looking for?'));
  await page.keyboard.type('cotton');
  await tabTo(page, page.getByRole('button', {name: 'Find alternatives'}));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', {name: 'Your considered alternatives.'})).toBeFocused();
  const alternatives = page.getByRole('article');
  await expect(alternatives).toHaveCount(2);
  await expect(alternatives.getByRole('heading', {level: 2})).toHaveText(['Canvas Tote Bag', 'Injection Test Cotton Shirt']);

  const tote = alternatives.first();
  await expect(tote.getByRole('region', {name: 'Proposal for Canvas Tote Bag'}).locator('.proposal-total')).toHaveText('USD 14');
  await expect(tote.getByText(/Inventory is unknown/)).toBeVisible();
  const priceButton = tote.getByRole('button', {name: 'Evidence for price'});
  await tabTo(page, priceButton);
  await page.keyboard.press('Enter');
  const proof = page.getByRole('dialog', {name: 'Evidence for price'});
  await expect(proof.getByText('proof-cart-demo:v1:variant:bag:price')).toBeVisible();
  await expect(proof.getByText('Synthetic fixture · proof-cart-demo · v1')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(priceButton).toBeFocused();

  await tabTo(page, tote.getByRole('link', {name: 'View all product facts'}));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', {level: 1})).toHaveText('Canvas Tote Bag');
  await tabTo(page, page.getByRole('link', {name: 'Your comparison (2/3)'}));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('2 of 3 products selected');
  await expect(page.getByRole('article').getByRole('heading', {level: 2})).toHaveText(['Canvas Tote Bag', 'Injection Test Cotton Shirt']);
  await tabTo(page, page.getByRole('button', {name: 'Remove Injection Test Cotton Shirt'}));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('1 of 3 products selected');
  await expect(page.getByRole('article').getByRole('heading', {level: 2})).toHaveText('Canvas Tote Bag');
  await expect(page.getByRole('status')).toBeFocused();

  expect(submissions.map(request => request.method)).toEqual(['POST', 'POST']);
  expect(submissions.map(request => request.url.origin)).toEqual(Array(2).fill(new URL(page.url()).origin));
  expect(submissions[0]?.url.pathname).toMatch(/^\/plan(?:\.data)?$/);
  expect(submissions[1]?.url.pathname).toMatch(/^\/compare(?:\.data)?$/);
});

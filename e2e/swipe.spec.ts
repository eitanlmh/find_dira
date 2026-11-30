import { expect, test, type Page } from '@playwright/test';

async function onboard(page: Page, name: string) {
  await page.goto('/');
  await page.getByTestId('welcome-name').fill(name);
  await page.getByTestId('welcome-start').click();
  await expect(page.getByTestId('top-card')).toBeVisible();
}

const topGroup = (page: Page) => page.getByTestId('top-card').getAttribute('data-group');

test('swipe right by dragging, the apartment lands in likes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await onboard(page, 'דנה');

  const card = page.getByTestId('top-card');
  const first = await topGroup(page);
  const box = await card.boundingBox();
  if (!box) throw new Error('no card');
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.35;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++) await page.mouse.move(x + i * 16, y + i * 2);
  await page.mouse.up();

  await expect.poll(() => topGroup(page)).not.toBe(first);
  await page.getByTestId('tab-likes').click();
  await expect(page.getByTestId('liked-row')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('buttons, keyboard and undo', async ({ page }) => {
  await onboard(page, 'נועה');
  const a = await topGroup(page);
  await page.getByRole('button', { name: 'לא בשבילי' }).click();
  await expect.poll(() => topGroup(page)).not.toBe(a);
  const b = await topGroup(page);
  await page.keyboard.press('ArrowUp'); // super-like
  await expect.poll(() => topGroup(page)).not.toBe(b);

  await page.getByRole('button', { name: 'ביטול' }).click();
  await expect.poll(() => topGroup(page)).toBe(b);

  await page.getByRole('button', { name: 'פרטים' }).first().click();
  await expect(page.getByTestId('details')).toBeVisible();
  // The map under the photos: OpenStreetMap tiles around the listing, tapping opens Google Maps.
  const map = page.getByTestId('mini-map');
  await expect(map).toBeVisible();
  await expect(map.locator('img.map-tile').first()).toHaveAttribute('src', /^https:\/\/tile\.openstreetmap\.org\/16\//);
  await expect(map.locator('a.map-link')).toHaveAttribute('href', /google\.com\/maps/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('details')).toBeHidden();
});

test('partners get a match when both like the same apartment', async ({ browser }) => {
  const dana = await browser.newPage({ locale: 'he-IL' });
  await onboard(dana, 'דנה');
  const liked = await topGroup(dana);
  await dana.keyboard.press('ArrowRight');
  await expect.poll(() => topGroup(dana)).not.toBe(liked);
  await dana.getByTestId('tab-partner').click();
  await dana.getByRole('button', { name: 'ליצור בית משותף' }).click();
  const code = (await dana.getByTestId('household-code').textContent())?.trim() ?? '';
  expect(code).toMatch(/^[A-Z2-9]{6}$/);

  const yossi = await browser.newPage({ locale: 'he-IL' });
  await onboard(yossi, 'יוסי');
  await yossi.getByTestId('tab-partner').click();
  await yossi.getByPlaceholder('קוד הזמנה').fill(code);
  await yossi.getByRole('button', { name: 'להצטרף עם קוד' }).click();
  await expect(yossi.getByTestId('household-code')).toHaveText(code);

  // Same filters and the same demo data: Yossi's first card is the one Dana liked.
  await yossi.getByTestId('tab-discover').click();
  await expect.poll(() => topGroup(yossi)).toBe(liked);
  await yossi.keyboard.press('ArrowRight');
  await expect(yossi.getByTestId('match')).toBeVisible();
  await expect(yossi.getByTestId('match')).toContainText('דנה');
});

test('a pasted Facebook post is parsed and added to likes', async ({ page }) => {
  await onboard(page, 'אורי');
  const post = 'להשכרה בנחלאות! דירת 3 חדרים, 70 מ"ר, קומה 2, מרפסת שמש, ממ"ד. 6,400 ₪ לחודש, כניסה מיידית. ללא תיווך';
  await page.goto(`/share?text=${encodeURIComponent(post)}`);
  await expect(page.getByTestId('import-text')).toHaveValue(post);
  await page.getByRole('button', { name: 'להוסיף לאהבתי' }).click();
  const result = page.getByTestId('import-result');
  await expect(result).toContainText('6,400');
  await expect(result).toContainText('נחלאות');
  await expect(result).toContainText('3 חד׳');
});

test('areas: only the north of Tel Aviv', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await onboard(page, 'איתן');
  await page.getByTestId('tab-settings').click();
  const areas = page.getByTestId('areas-tel-aviv');
  await areas.getByRole('button', { name: 'כל הצפון' }).click();
  await expect(areas.getByRole('button', { name: 'הצפון הישן' })).toHaveClass(/on/);
  await expect(areas.getByRole('button', { name: 'כל העיר' })).not.toHaveClass(/on/);
  await page.getByRole('button', { name: 'שמירה' }).click();
  await page.getByTestId('tab-discover').click();

  const north = /הצפון|בבלי|רמת אביב|אביבים|אפקה|צהלה|תל ברוך|הדר יוסף|נווה שרת|רמת החייל|נמל תל אביב|הגוש הגדול|כיכר המדינה|קרית שאול|גבעת עמל|שיכון דן|אזורי חן|נופי ים|תכנית ל|פארק צמרת|צמרות איילון|המשתלה/;
  for (let i = 0; i < 4; i++) {
    const card = page.getByTestId('top-card');
    await expect(card.locator('.card-place')).toHaveText(north);
    const group = await topGroup(page);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => topGroup(page)).not.toBe(group);
  }
  expect(errors).toEqual([]);
});

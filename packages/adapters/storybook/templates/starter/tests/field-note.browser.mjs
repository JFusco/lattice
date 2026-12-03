import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storyBrowser } from './story-browser.mjs';
test('AC-FIELDNOTE-2: activating the note disclosure reveals its authored detail', async (t) => {
  const { browser, url } = await storyBrowser(t);
  const page = await browser.newPage();
  await page.goto(url('components-field-note--with-disclosure'));
  const summary = page.locator('summary');
  await summary.waitFor();
  const detail = page.getByText('The trail opens at low tide.');
  assert.equal(await detail.isVisible(), false);
  await summary.click();
  assert.ok(await detail.isVisible());
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storyBrowser } from './story-browser.mjs';

test('AC-CAROUSEL-1: buttons and arrow keys navigate slides without exposing hidden controls', async (t) => {
  const { browser, url } = await storyBrowser(t);
  const page = await browser.newPage();
  await page.goto(url('components-carousel--manual'));
  const previous = page.getByRole('button', { name: 'Previous' });
  const next = page.getByRole('button', { name: 'Next' });
  await next.click();
  await page.getByText('Slide 2 of 2').waitFor();
  assert.ok(await page.getByRole('heading', { name: 'Ridge walk' }).isVisible());
  assert.equal(await page.getByRole('heading', { name: 'Coastal path' }).count(), 0);
  await previous.click();
  await page.getByText('Slide 1 of 2').waitFor();
  const viewport = page.getByRole('group', { name: 'Slides', exact: true });
  await viewport.focus();
  await page.keyboard.press('ArrowRight');
  await page.getByText('Slide 2 of 2').waitFor();
  await page.keyboard.press('ArrowLeft');
  await page.getByText('Slide 1 of 2').waitFor();
  assert.ok(await viewport.evaluate((el) => el === document.activeElement));
});

test('AC-CAROUSEL-2: automatic movement pauses, resumes and respects reduced motion', async (t) => {
  const { browser, url } = await storyBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  await page.goto(url('components-carousel--automatic'));
  const pause = page.getByRole('button', { name: 'Pause scrolling' });
  await pause.waitFor();
  const strip = page.getByRole('group', { name: 'Slides', exact: true }).locator(':scope > div');
  const before = await strip.evaluate((el) => getComputedStyle(el).transform);
  await page.waitForFunction(
    (original) => {
      const strip = document.querySelector('[aria-label="Slides"] > div');
      return getComputedStyle(strip).transform !== original;
    },
    before,
    { timeout: 7000 },
  );
  await pause.click();
  const play = page.getByRole('button', { name: 'Start scrolling' });
  await play.waitFor();
  await play.click();
  await pause.waitFor();
  await page.getByRole('button', { name: 'Next' }).focus();
  await play.waitFor();

  await play.click();
  await pause.waitFor();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await play.waitFor();
  assert.ok(await play.isDisabled());

  const reduced = await browser.newPage({ reducedMotion: 'reduce' });
  await reduced.goto(url('components-carousel--automatic'));
  await reduced.getByRole('button', { name: 'Next' }).click();
  await reduced.getByText('Slide 2 of 2').waitFor();
  assert.ok(await reduced.getByRole('button', { name: 'Start scrolling' }).isDisabled());
  assert.equal(await reduced.getByRole('button', { name: 'Pause scrolling' }).count(), 0);
});

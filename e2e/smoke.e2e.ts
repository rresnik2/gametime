import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// P3-OPS-03 (#72): the web export against a real local Supabase with the seed data
// (supabase/seed.sql). See README.md, "Web smoke test".

const STREAMERS = /^(pixelpilot|nova|kartqueen|blockhead|combo_king)'s profile$/;
const LOCAL = ['127.0.0.1', 'localhost'];

/** The seeded streams' videos are on other people's servers; this test isn't about them. */
async function localOnly(context: BrowserContext) {
  await context.route(
    (url) => url.protocol.startsWith('http') && !LOCAL.includes(url.hostname),
    (route) => route.abort(),
  );
}

/** Errors the app didn't catch. The test fails on any. */
function crashes(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

const streamer = (page: Page) => page.getByRole('button', { name: STREAMERS }).filter({ visible: true }).first();

test('a new viewer sees a live stream, signs up and chats', async ({ page, context, browser, baseURL }) => {
  await localOnly(context);
  const errors = crashes(page);
  const id = Date.now().toString(36);
  const username = `smoke_${id}`;
  const message = `hello from ${username}`;

  await test.step('onboarding leads to the feed, with a seeded stream', async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'What do you play?' })).toBeVisible();
    for (const game of ['Arena Shooter', 'Kart Racing', 'Puzzle']) await page.getByRole('checkbox', { name: game }).click();
    await page.getByRole('button', { name: 'Start watching' }).click();
    await expect(streamer(page)).toBeVisible();
    // Signed out: chat can be read, not written.
    await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0);
  });

  await test.step('sign up', async () => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await page.getByLabel('Email').fill(`${username}@gametime.test`);
    await page.getByLabel('Password', { exact: true }).fill(`local-only-${id}`);
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Birth month').selectOption('May');
    await page.getByLabel('Birth day').selectOption('5');
    await page.getByLabel('Birth year').selectOption('2000');
    await page.getByRole('checkbox', { name: /^I agree/ }).click();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText(`Signed in as ${username}@gametime.test`)).toBeVisible();
  });

  await test.step('a chat message sends, and someone else sees it arrive', async () => {
    const feed = page.waitForResponse((r) => r.url().includes('/rpc/get_feed') && r.request().method() === 'POST');
    await page.goto('/');
    const [stream] = (await (await feed).json()) as { stream_id: string; streamer_username: string }[];
    await page.goto(`/?stream=${stream.stream_id}`);
    const watching = (p: Page) =>
      p.getByRole('button', { name: `${stream.streamer_username}'s profile`, exact: true }).filter({ visible: true }).first();
    await expect(watching(page)).toBeVisible();
    const box = page.getByLabel('Message', { exact: true });
    await expect(box).toBeVisible();

    // A second viewer on the same stream, signed out, on a device that's done onboarding.
    const other = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
    await localOnly(other);
    const watcher = await other.newPage();
    const watcherErrors = crashes(watcher);
    await other.addInitScript(() => localStorage.setItem('gametime.onboarded', 'true'));
    const history = watcher.waitForResponse(
      (r) => r.url().includes('/chat_messages') && r.url().includes(stream.stream_id) && r.request().method() === 'GET',
    );
    await watcher.goto(`/?stream=${stream.stream_id}`);
    await expect(watching(watcher)).toBeVisible();
    await history;

    await box.fill(message);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText(message).filter({ visible: true }).first()).toBeVisible();
    await expect(box).toHaveValue('');
    await expect(watcher.getByText(message).filter({ visible: true }).first()).toBeVisible();

    expect(watcherErrors).toEqual([]);
    await other.close();
  });

  expect(errors).toEqual([]);
});

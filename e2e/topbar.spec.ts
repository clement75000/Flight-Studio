import { createServer, request, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { door } from './data.ts';

const HOST = `127.0.0.1:${process.env['E2E_PORT'] ?? 4491}`;
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/topbar-${name}.png` });
const enter = async (page: Page, base = '') => {
  await page.goto(`${base}${door()}`);
};
const button = (page: Page) => page.getByRole('button', { name: /^Connections:/ });
const panel = (page: Page) => page.getByRole('region', { name: 'Connections' });
/** The server's answer, with some of it changed. */
const pretend = (page: Page, change: { connections?: object; recording?: object }) =>
  page.route('**/api/state', async (route) => {
    const r = await route.fetch();
    const s = (await r.json()) as { connections: object };
    await route.fulfill({
      response: r,
      json: { ...s, ...change, connections: { ...s.connections, ...change.connections } },
    });
  });

/** Stands between the page and the server, so the link can be cut without touching the server. */
class Between {
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();
  port = 0;
  async open(): Promise<void> {
    const server = createServer((q, r) => {
      const headers = { ...q.headers, host: HOST };
      if (headers.origin) headers.origin = `http://${HOST}`;
      const [host, port] = HOST.split(':');
      const up = request({ host, port, path: q.url, method: q.method, headers }, (a) => {
        r.writeHead(a.statusCode ?? 502, a.headers);
        a.pipe(r);
      });
      up.on('error', () => r.destroy());
      r.on('close', () => up.destroy());
      q.pipe(up);
    });
    server.on('connection', (s) => {
      this.sockets.add(s);
      s.on('close', () => this.sockets.delete(s));
    });
    await new Promise<void>((done) => server.listen(this.port, '127.0.0.1', done));
    this.port = (server.address() as AddressInfo).port;
    this.server = server;
  }
  async cut(): Promise<void> {
    const closed = new Promise((done) => this.server?.close(done) ?? done(null));
    for (const s of this.sockets) s.destroy();
    await closed;
    this.server = null;
  }
}

test('shows what it is connected to', async ({ page }) => {
  await enter(page);
  await expect(button(page)).toHaveText(/Connected/);
  await expect(button(page)).toHaveAttribute('aria-expanded', 'false');
  await button(page).press('Enter');
  await expect(button(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(panel(page)).toBeFocused();
  for (const name of [
    'Flight-Studio',
    'Simulator',
    'Shot Director',
    'Claude Code',
    'Remote access',
  ])
    await expect(panel(page).getByRole('listitem').filter({ hasText: name }).first()).toBeVisible();
  await expect(panel(page).getByText('Signed in')).toBeVisible();
  await shot(page, 'panel');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(button(page)).toBeFocused();
  await button(page).click();
  await page.locator('#content').click({ position: { x: 5, y: 300 } });
  await expect(panel(page)).toBeHidden();
  await button(page).click();
  await panel(page).getByRole('link', { name: 'Open settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(panel(page)).toBeHidden();
});

test('says what to do when something is wrong', async ({ page }) => {
  await pretend(page, {
    connections: { simulator: 'down', camera: 'unknown', claude: 'signed-out' },
  });
  await enter(page);
  await expect(button(page)).toHaveText(/1 to check/);
  // The server is fine, and the bar says so apart from the rest.
  await expect(button(page)).toHaveText(/Server/);
  await expect(button(page)).toHaveAccessibleName(/server connected/);
  await button(page).click();
  await expect(panel(page).getByText('sign in with /login')).toBeVisible();
  await expect(panel(page).getByText('Waits for the simulator')).toBeVisible();
  for (const theme of ['suite', 'night', 'light', 'contrast']) {
    await page.evaluate((t) => (document.documentElement.dataset['theme'] = t), theme);
    await shot(page, `trouble-${theme}`);
  }
});

test('keeps the page when the server is lost, and comes back by itself', async ({ page }) => {
  const between = new Between();
  await between.open();
  try {
    await enter(page, `http://127.0.0.1:${between.port}`);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Folders' }).click();
    await expect(button(page)).toHaveText(/Connected/);
    await between.cut();
    await expect(button(page)).toHaveText(/Reconnecting/);
    await expect(button(page)).not.toHaveText(/Server|Connected/);
    await expect(page.getByRole('status').filter({ hasText: 'Reconnecting' })).toHaveCount(1);
    await expect(page.getByLabel('Flights folder')).toBeVisible();
    await button(page).click();
    await expect(panel(page).getByText('A running recording is safe')).toBeVisible();
    await expect(panel(page).getByText('Not checked')).toHaveCount(4);
    await shot(page, 'lost');
    await between.open();
    await expect(button(page)).toHaveText(/Connected/);
    await expect(panel(page).getByText('Signed in')).toBeVisible();
  } finally {
    await between.cut();
  }
});

test('fills the screen, and follows it', async ({ page }) => {
  await enter(page);
  const full = () => page.evaluate(() => document.fullscreenElement !== null);
  await page.getByRole('button', { name: 'Full screen', exact: true }).click();
  const leave = page.getByRole('button', { name: 'Leave full screen' });
  await expect(leave).toBeVisible();
  expect(await full()).toBe(true);
  await page.evaluate(() => document.exitFullscreen()); // as Esc does
  await expect(page.getByRole('button', { name: 'Full screen', exact: true })).toBeVisible();
  await page.keyboard.press('Alt+Enter');
  await expect(leave).toBeVisible();
  await leave.click();
  await expect(leave).toBeHidden();
  expect(await full()).toBe(false);
});

test('leaves the button out where the browser can’t fill the screen', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => undefined });
  });
  await enter(page);
  await expect(button(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /full screen/i })).toHaveCount(0);
});

for (const [name, width, height] of [
  ['phone', 360, 740],
  ['phone-wide', 740, 360],
  ['tablet', 820, 1180],
  ['desk', 1440, 900],
] as const)
  test(`the bar fits a ${name} while recording`, async ({ page }) => {
    await pretend(page, {
      connections: { simulator: 'down', camera: 'silent', claude: 'signed-out' },
      recording: {
        flight: 'x',
        take: '01-take',
        mode: 'game',
        test: false,
        pid: 1,
        startedAt: Date.now() - 3_723_000,
        beat: Date.now(),
        state: 'recording',
        message: '',
        bytes: 1e9,
        freeBytes: 1e11,
        simulator: true,
        aircraft: '',
        phase: 'Cruise',
        alt: 35000,
        ias: 280,
        sound: true,
      },
    });
    await page.setViewportSize({ width, height });
    await enter(page);
    await page.getByRole('link', { name: /Recording/ }).click();
    await expect(button(page)).toBeInViewport({ ratio: 1 });
    await shot(page, `${name}-bar`);
    // Nothing in the bar is cut off or lies on something else.
    const boxes = await page
      .locator('.bar :is(a, button)')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    for (const [i, a] of boxes.entries()) {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.right).toBeLessThanOrEqual(width);
      expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(43.5);
      for (const b of boxes.slice(i + 1))
        expect(
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5,
        ).toBe(false);
    }
    await button(page).click();
    await expect(panel(page)).toBeInViewport({ ratio: 1 });
    await shot(page, `${name}-panel`);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  });

test('stays in sight while the page scrolls', async ({ page }) => {
  await enter(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  for (const [width, height] of [
    [1440, 600],
    [390, 700],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => {
      scrollTo(0, 400);
    });
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(400);
    const bar = await page.locator('.bar').boundingBox();
    expect(bar?.y).toBe(0);
    // What sticks under the bar counts on this height.
    const said = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.height = 'var(--bar)';
      document.body.append(probe);
      const { height: h } = probe.getBoundingClientRect();
      probe.remove();
      return h;
    });
    expect(bar?.height).toBe(said);
    await button(page).click();
    await expect(panel(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await shot(page, `scrolled-${width}`);
  }
});

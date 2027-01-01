#!/usr/bin/env bun
/**
 * tools/verify-wall-browser.ts — Real headless Chrome verification for /panel (1920x1080)
 * and / (390x844), plus screenshot and social-preview rendering.
 *
 * Usage:
 *   bun tools/verify-wall-browser.ts --home
 *   bun tools/verify-wall-browser.ts --all-views
 *   bun tools/verify-wall-browser.ts --all-views --screenshots
 *   bun tools/verify-wall-browser.ts --stress
 *
 * `--stress` runs the --all-views check against a stress run (`bun run stress --look <id>`, so port
 * 7790 must be free), once per look pack, and saves a screenshot of each view it opens in
 * var/stress-shots/<look>/ (or $BURROW_EVIDENCE_DIR/<look>/).
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { TASKS_WITH_KOIN } from '../client/src/wall/home/places.ts';
import { createApp } from '../server/app.ts';
import { loadLooks } from '../server/looks.ts';
import { seedTasks } from '../server/modules/tasks/seed.ts';
import { issueSecrets, seed } from '../server/seed.ts';
import { refuseTakenPort, STRESS_PORT } from './stress.ts';

const ROOT = resolve(import.meta.dir, '..');

function findChromeBinary(): string {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((x): x is string => Boolean(x));
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error('Could not find Google Chrome or Chromium binary.');
}

class CdpSession {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  public consoleErrors: string[] = [];
  public pageErrors: string[] = [];
  public networkFailures: string[] = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (typeof msg.id === 'number') {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else p.resolve(msg.result);
        }
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params?.exceptionDetails;
        this.pageErrors.push(details?.exception?.description || details?.text || 'Uncaught exception');
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        if (msg.params?.type === 'error') {
          const text = (msg.params?.args ?? []).map((a: any) => a.value ?? a.description ?? '').join(' ');
          this.consoleErrors.push(text);
        }
      } else if (msg.method === 'Log.entryAdded') {
        const entry = msg.params?.entry;
        if (entry?.level === 'error') {
          const url = String(entry.url ?? '');
          if (!url.includes('favicon.ico') && !url.includes('127.0.0.1:6055')) {
            this.consoleErrors.push(`${entry.source}: ${entry.text} (${url})`);
          }
        }
      } else if (msg.method === 'Network.responseReceived') {
        const res = msg.params?.response;
        const status = Number(res?.status ?? 200);
        const url = String(res?.url ?? '');
        if (status >= 400 && !url.includes('favicon.ico')) {
          this.networkFailures.push(`HTTP ${status} ${url}`);
        }
      }
    });
  }

  static async connect(wsUrl: string): Promise<CdpSession> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', (e) => reject(new Error(`CDP WebSocket error: ${String(e)}`)), { once: true });
    });
    const session = new CdpSession(ws);
    await session.send('Page.enable');
    await session.send('Runtime.enable');
    await session.send('Log.enable');
    await session.send('Network.enable');
    return session;
  }

  send<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async setViewport(width: number, height: number, mobile = false): Promise<void> {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
  }

  async navigate(url: string, waitMs = 900): Promise<void> {
    await this.send('Page.navigate', { url });
    await this.waitFor(
      `document.readyState === 'complete' && (document.getElementById('root')?.children.length ?? 0) > 0`,
      10_000,
    );
    await Bun.sleep(waitMs);
  }

  async eval<T = any>(expression: string): Promise<T> {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(`Eval error (${expression}): ${res.exceptionDetails.text}`);
    }
    return res?.result?.value as T;
  }

  async waitFor(predicateJs: string, timeoutMs = 10_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const ok = await this.eval<boolean>(`Boolean(${predicateJs})`);
        if (ok) return;
      } catch {
        // retry while navigating
      }
      await Bun.sleep(100);
    }
    throw new Error(`Timed out waiting for condition: ${predicateJs}`);
  }

  async screenshot(outPath: string): Promise<void> {
    const { data } = await this.send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
    mkdirSync(resolve(outPath, '..'), { recursive: true });
    writeFileSync(outPath, Buffer.from(data, 'base64'));
  }

  /** A real mouse click at a place on the page. */
  async clickAt(x: number, y: number): Promise<void> {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  }

  /** A real finger's tap there, with the mouse events the browser makes up after it. */
  async tapAt(x: number, y: number): Promise<void> {
    await this.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await this.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  async pressEscape(): Promise<void> {
    for (const type of ['keyDown', 'keyUp']) {
      await this.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }
  }

  assertClean(context: string): void {
    if (this.pageErrors.length > 0) {
      throw new Error(`[${context}] Page errors:\n  ${this.pageErrors.join('\n  ')}`);
    }
    if (this.consoleErrors.length > 0) {
      throw new Error(`[${context}] Console errors:\n  ${this.consoleErrors.join('\n  ')}`);
    }
    if (this.networkFailures.length > 0) {
      throw new Error(`[${context}] Network errors:\n  ${this.networkFailures.join('\n  ')}`);
    }
  }

  close(): void {
    try {
      this.ws.close();
    } catch {}
  }
}

async function launchChrome(userDataDir: string): Promise<{ proc: ReturnType<typeof Bun.spawn>; wsUrl: string }> {
  const chromeBin = findChromeBinary();
  const proc = Bun.spawn(
    [
      chromeBin,
      '--headless=new',
      '--remote-debugging-port=0',
      '--window-size=1920,1080',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-extensions',
      '--mute-audio',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  );

  const portFile = join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + 15_000;
  let port = 0;
  while (Date.now() < deadline) {
    if (existsSync(portFile)) {
      const lines = readFileSync(portFile, 'utf8').trim().split('\n');
      port = Number(lines[0]);
      if (port > 0) break;
    }
    await Bun.sleep(100);
  }
  if (!port) {
    proc.kill();
    throw new Error('Timed out waiting for Chrome DevToolsActivePort');
  }

  try {
    const targetsRes = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = (await targetsRes.json()) as { type: string; webSocketDebuggerUrl?: string }[];
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error('No debuggable page target found in headless Chrome');
    return { proc, wsUrl: pageTarget.webSocketDebuggerUrl };
  } catch (error) {
    proc.kill();
    throw error;
  }
}

async function startTempServer(tmpDir: string): Promise<{ url: string; stop: () => void }> {
  process.env.BURROW_DEMO_MODE = 'on';
  const dbPath = join(tmpDir, 'verify-wall.sqlite');
  const app = createApp(dbPath);
  seed(app.db);
  seedTasks(app.db);
  await issueSecrets(app.db);

  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(req, srv) {
      const ip = srv.requestIP(req)?.address;
      return app.fetch(req, ip);
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    stop: () => {
      server.stop(true);
      app.db.close();
    },
  };
}

/** Whose house the wall is showing: whom to open behind FAMILY, and the `data-theme` it must paint, when known. */
type House = { person: string; pin: string; theme?: string; shoppers?: Shopper[] };
/** A child with something still to save for, whose shop is opened at the wall too, and the name its picture is saved under. */
type Shopper = { person: string; pin: string; shot: string };
type DriveOptions = { allViews: boolean; writeScreenshots: boolean; evidenceDir: string | null };

/** Each element a finger could scroll now, as `tag.class width/visible x height/visible`. The page itself hides its overflow, so its own size cannot tell. */
const SCROLLERS = `Array.from(document.querySelectorAll('body *')).filter((el) => {
  const { overflowX, overflowY } = getComputedStyle(el);
  const scrolls = (overflow) => overflow === 'auto' || overflow === 'scroll';
  return (scrolls(overflowX) && el.scrollWidth > el.clientWidth) || (scrolls(overflowY) && el.scrollHeight > el.clientHeight);
}).map((el) => el.tagName.toLowerCase() + '.' + el.className + ' ' + el.scrollWidth + '/' + el.clientWidth + ' x ' + el.scrollHeight + '/' + el.clientHeight)`;

/** Whose list on the FAMILY board has tasks but shows none of them whole (#159). */
const LISTS_WITH_NO_TASK = `Array.from(document.querySelectorAll('.tasks-board-card')).filter((card) => {
  const box = card.querySelector('.tasks-board-items').getBoundingClientRect();
  const rows = Array.from(card.querySelectorAll('.tasks-board-row'));
  return rows.length > 0 && !rows.some((row) => {
    const { top, bottom, height } = row.getBoundingClientRect();
    return height > 0 && top >= box.top - 1 && bottom <= box.bottom + 1;
  });
}).map((card) => card.querySelector('.tasks-who-name').textContent)`;

/** What is wrong with the open shop (#263): a part outside its card, text or a button too small for the wall, or a bar without "more to go" (or the words without a bar). */
const SHOP_WRONG = `(() => {
  const shop = document.querySelector('.koin-shop');
  const says = (el) => '.' + el.className + ' "' + el.textContent.trim().slice(0, 30) + '"';
  const seen = (el) => el.getClientRects().length > 0;
  const outside = [['.koin-item > *, .koin-more > i', '.koin-item'], ['.card > *, .koin-waiting > *, .koin-item', '.card']].flatMap(([parts, holder]) =>
    Array.from(shop.querySelectorAll(parts)).filter((el) => {
      if (!seen(el)) return false;
      const a = el.getBoundingClientRect(), b = el.parentElement.closest(holder).getBoundingClientRect();
      return a.left < b.left - 1 || a.right > b.right + 1 || a.top < b.top - 1 || a.bottom > b.bottom + 1;
    }).map((el) => says(el) + ' is outside its ' + holder));
  const small = Array.from(shop.querySelectorAll('*')).filter((el) => seen(el) && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(el).fontSize) < 20)
    .map((el) => says(el) + ' is under 20px');
  const targets = Array.from(shop.querySelectorAll('button')).filter((el) => el.offsetWidth < 64 || el.offsetHeight < 64).map((el) => says(el) + ' is under 64px');
  const bars = Array.from(shop.querySelectorAll('.koin-item')).filter((item) => /more to go$/.test(item.querySelector('.koin-item-words').textContent) !== (item.querySelector('.koin-more') !== null))
    .map((item) => says(item) + ' has a bar and no "more to go", or the words and no bar');
  return [...outside, ...small, ...targets, ...bars];
})()`;

/** What the front page cuts (#162): a line of the masthead's title, the chore report, the weather ear or the foot that runs past its box, or a head its ears have pushed taller. */
const FRONT_CUT = `(() => {
  const head = document.querySelector('.wall-front-head');
  const grown = head.scrollHeight > head.clientHeight ? ['.wall-front-head is ' + head.scrollHeight + 'px of ' + head.clientHeight] : [];
  const cut = [
    ['.wall-front-title', '.wall-front-name'],
    ['.wall-front-chores', '.wall-front-kick, .wall-ring, .wall-front-gname, .wall-front-gcount'],
    ['.wall-front-ear[data-front-ear="weather"]', '.wall-front-k, .wall-front-wxrow > *, .wall-front-s'],
    ['.wall-front-foot', '.wall-front-foot > *, .wall-front-mid > *'],
  ].flatMap(([holder, parts]) => {
    const box = document.querySelector(holder).getBoundingClientRect();
    return Array.from(document.querySelectorAll(holder + ' :is(' + parts + ')')).filter((part) => {
      const range = document.createRange();
      range.selectNodeContents(part);
      // A line that ends in an ellipsis is cut on purpose, so its own box counts; any other line counts by its words.
      const drawn = getComputedStyle(part).textOverflow === 'ellipsis' || !part.textContent || part.matches('.wall-ring, [data-cut="true"]') ? part : range;
      const { left, right, top, bottom } = drawn.getBoundingClientRect();
      return left < box.left - 1 || right > box.right + 1 || top < box.top - 1 || bottom > box.bottom + 1;
    }).map((part) => holder + ' cuts "' + part.textContent + '"');
  });
  return grown.concat(cut);
})()`;

/** What is wrong inside the home board's blocks: words or a control out of their block or under the note, words over the step a block makes round it, a child over the foot of Tasks, a balance cut short, or text under 20px. A tilted photo is left out: its box is not its edge. */
const BLOCKS_WRONG = `(() => {
  const note = document.querySelector('.wall-home > [data-place="note"]').getBoundingClientRect();
  return Array.from(document.querySelectorAll('.wall-block:not(.wall-photo)')).flatMap((block) => {
    const box = block.getBoundingClientRect();
    const foot = block.querySelector('[data-place="countdown"], .wall-tasks-foot')?.getBoundingClientRect().top ?? Infinity;
    const step = (side) => parseFloat(block.style.getPropertyValue('--step-' + side));
    return Array.from(block.querySelectorAll('b, em, time, p, button, span')).flatMap((el) => {
      const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
      if (!width || !height || el.closest('.wall-hidden')) return [];
      const says = block.dataset.wallBlock + ' "' + el.textContent.trim().slice(0, 30) + '"';
      return [
        left < box.left - 1 || right > box.right + 1 || top < box.top - 1 || bottom > box.bottom + 1 ? says + ' is outside its block' : '',
        left < note.right && right > note.left && top < note.bottom && bottom > note.top ? says + ' is under the note' : '',
        block.dataset.stepped && left < box.left + step('right') && right > box.left + step('left') && top < box.top + step('foot') ? says + ' is over the step' : '',
        el.matches('.wall-koin b') && el.scrollWidth > el.clientWidth + 1 ? says + ' is a balance cut short' : '',
        el.matches('.wall-girl') && bottom > foot + 1 ? says + ' is over the foot' : '',
        el.childElementCount === 0 && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 20 ? says + ' is under 20px' : '',
      ].filter(Boolean);
    });
  });
})()`;

async function assertFrontUncut(cdp: CdpSession, context: string): Promise<void> {
  const cut = await cdp.eval<string[]>(FRONT_CUT);
  if (cut.length > 0) throw new Error(`[${context}] The front page cuts:\n  ${cut.join('\n  ')}`);
}

/** The wall as it stands: 1920×1080 with nothing to scroll, and no error heard since the page opened. */
async function assertWall(cdp: CdpSession, context: string): Promise<void> {
  const [width, height] = await cdp.eval<[number, number]>('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]');
  if (width !== 1920 || height !== 1080) throw new Error(`[${context}] Expected a 1920x1080 no-scroll wall stage, got ${width}x${height}`);
  const scrollers = await cdp.eval<string[]>(SCROLLERS);
  if (scrollers.length > 0) throw new Error(`[${context}] The wall can scroll inside:\n  ${scrollers.join('\n  ')}`);
  cdp.assertClean(context);
}

/** From the wall's home to the FAMILY board. */
async function openFamilyBoard(cdp: CdpSession, baseUrl: string): Promise<void> {
  await cdp.navigate(`${baseUrl}/panel`, 700);
  await cdp.eval(`(() => {
    const btn = document.querySelector('[data-wall-door="family"]') || Array.from(document.querySelectorAll('button')).find(b => /FAMILY/i.test(b.textContent || ''));
    if (!btn) throw new Error('FAMILY button not found');
    btn.click();
  })()`);
  await Bun.sleep(600);
}

/** From the FAMILY board to that person's PIN pad. */
async function openPinPad(cdp: CdpSession, person: string): Promise<void> {
  await cdp.eval(`(() => {
    const name = ${JSON.stringify(person)};
    const personBtn = Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').includes(name) || (b.getAttribute('aria-label') || '').includes(name));
    if (!personBtn) throw new Error('FAMILY person button (' + name + ') not found to open PIN pad');
    personBtn.click();
  })()`);
  await cdp.waitFor(
    `Array.from(document.querySelectorAll('button')).some(b => (b.textContent || '').trim() === '1')`,
    5_000,
  );
  await Bun.sleep(400);
}

/** From the PIN pad to the open list. */
async function enterPin(cdp: CdpSession, pin: string): Promise<void> {
  for (const digit of pin) {
    await cdp.eval(`(() => {
      const key = Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').trim() === '${digit}');
      if (!key) throw new Error('PIN pad digit "${digit}" button not found');
      key.click();
    })()`);
    await Bun.sleep(100);
  }
  await cdp.waitFor(
    `document.querySelector('.tasks-open') !== null && document.querySelector('.koin-tabs') !== null`,
    5_000,
  );
  // The sheet fades in over the board while the list is read.
  await Bun.sleep(700);
}

/** From the open list to its shop, pictured and checked (#263). */
async function checkShop(cdp: CdpSession, context: string, evidence: () => Promise<void>): Promise<void> {
  await cdp.eval(`document.querySelectorAll('.koin-tabs button')[1].click()`);
  await cdp.waitFor(`document.querySelector('.koin-shop .koin-item') !== null`, 5_000);
  await Bun.sleep(400);
  await evidence();
  await assertWall(cdp, context);
  const wrong = await cdp.eval<string[]>(SHOP_WRONG);
  if (wrong.length > 0) throw new Error(`[${context}] The shop:\n  ${wrong.join('\n  ')}`);
}

/** Opens the wall (and with `allViews` each of its views, then the portal on a phone) at `baseUrl`; throws at the first thing wrong. */
async function driveHouse(cdp: CdpSession, baseUrl: string, house: House, { allViews, writeScreenshots, evidenceDir }: DriveOptions): Promise<void> {
  const evidence = async (name: string) => {
    if (evidenceDir) await cdp.screenshot(join(evidenceDir, `${name}.png`));
  };
  await cdp.setViewport(1920, 1080, false);

  // 1. Home board at 1920x1080 (ISC-21)
  await cdp.navigate(`${baseUrl}/panel`, 1100);
  await cdp.waitFor(
    `document.querySelector('[data-wall-block="today"]') !== null && document.querySelector('[data-place="dinner"]') !== null`,
    10_000,
  );

  await evidence('wall-home-1920x1080');
  await assertWall(cdp, 'home-board');
  const homeCheck = await cdp.eval<{
    theme: string;
    taskRows: number;
    blocks: string[];
    places: string[];
    doors: string[];
    hasWeather: boolean;
    hasTimerBtn: boolean;
  }>(`(() => {
    const blocks = Array.from(document.querySelectorAll('[data-wall-block]')).map(el => el.getAttribute('data-wall-block') || '');
    const places = Array.from(document.querySelectorAll('[data-place]')).map(el => el.getAttribute('data-place') || '');
    const doors = Array.from(document.querySelectorAll('[data-wall-door], .wall-dock button')).map(el => (el.textContent || '').trim());
    return {
      theme: document.documentElement.dataset.theme || '',
      taskRows: Number(document.querySelector('[data-wall-block="tasks"]')?.getAttribute('data-rows') ?? 1),
      blocks,
      places,
      doors,
      hasWeather: document.body.innerText.includes('°'),
      hasTimerBtn: /timer/i.test(document.body.innerText),
    };
  })()`);

  if (house.theme && homeCheck.theme !== house.theme) {
    throw new Error(`Expected the wall painted in "${house.theme}", got "${homeCheck.theme}"`);
  }
  for (const requiredBlock of ['today', 'tasks', 'music', 'photo', 'verse', 'dock']) {
    if (!homeCheck.blocks.includes(requiredBlock)) {
      throw new Error(`Missing home board block [data-wall-block="${requiredBlock}"]. Found: ${homeCheck.blocks.join(', ')}`);
    }
  }
  // Lists in three rows or more have no koin place (TASKS_WITH_KOIN, client/src/wall/home/places.ts).
  const koinPlace = homeCheck.taskRows <= TASKS_WITH_KOIN.rows ? ['koin'] : [];
  for (const requiredPlace of ['dinner', 'note', ...koinPlace, 'countdown', 'weather', 'timer']) {
    if (!homeCheck.places.includes(requiredPlace)) {
      throw new Error(`Missing home board place [data-place="${requiredPlace}"]. Found: ${homeCheck.places.join(', ')}`);
    }
  }
  if (!homeCheck.hasWeather || !homeCheck.hasTimerBtn) {
    throw new Error(`Missing header weather (${homeCheck.hasWeather}) or timer control (${homeCheck.hasTimerBtn})`);
  }
  console.log('✓ /panel home board verified at 1920×1080 (all 6 blocks, weather, timer, dock, 0 overflow, 0 errors)');

  if (writeScreenshots) await cdp.screenshot(join(ROOT, 'docs/screenshots/wall-home.png'));

  if (allViews) {
    // 2. THE DAY (Month & Week views + Add event button)
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => /THE DAY/i.test(b.textContent || ''));
      if (!btn) throw new Error('THE DAY button not found');
      btn.click();
    })()`);
    await cdp.waitFor(
      `document.querySelector('.wall-month-body:not([hidden])') !== null && (document.querySelector('[data-add-event="button"]') !== null || Array.from(document.querySelectorAll('button')).some(b => /Add event/i.test(b.textContent || '')))`,
      5_000,
    );
    await Bun.sleep(400);
    await evidence('wall-month-1920x1080');
    await assertWall(cdp, 'the-day-month');

    await cdp.eval(`(() => {
      const weekBtn = document.querySelector('[data-wall-page="week"]') || Array.from(document.querySelectorAll('button')).find(b => /^Week\\b/i.test((b.textContent || '').trim()));
      if (!weekBtn) throw new Error('THE DAY Week tab button not found');
      weekBtn.click();
    })()`);
    await cdp.waitFor(
      `document.querySelector('.wall-week') !== null && (document.querySelector('[data-add-event="button"]') !== null || Array.from(document.querySelectorAll('button')).some(b => /Add event/i.test(b.textContent || '')))`,
      5_000,
    );
    await Bun.sleep(400);
    await evidence('wall-week-1920x1080');
    await assertWall(cdp, 'the-day-week');

    await cdp.eval(`(() => {
      const monthBtn = document.querySelector('[data-wall-page="month"]') || Array.from(document.querySelectorAll('button')).find(b => /^Month\\b/i.test((b.textContent || '').trim()));
      if (!monthBtn) throw new Error('THE DAY Month tab button not found');
      monthBtn.click();
    })()`);
    await cdp.waitFor(`document.querySelector('.wall-month-body:not([hidden])') !== null`, 5_000);
    await assertWall(cdp, 'the-day-month-return');
    console.log('✓ THE DAY (Month & Week views + Add event button) verified at 1920×1080');

    // 3. FAMILY (PIN pad + one person's PIN)
    await openFamilyBoard(cdp, baseUrl);
    await evidence('wall-family-board-1920x1080');
    await assertWall(cdp, 'family-board');
    const namesWithNoTask = await cdp.eval<string[]>(LISTS_WITH_NO_TASK);
    if (namesWithNoTask.length > 0) throw new Error(`[family-board] No whole task shows on the list of: ${namesWithNoTask.join(', ')}`);
    await openPinPad(cdp, house.person);
    await evidence('wall-pin-pad-1920x1080');
    await assertWall(cdp, 'pin-pad');
    await enterPin(cdp, house.pin);
    await evidence('wall-family-1920x1080');
    await assertWall(cdp, 'family-pin');
    console.log('✓ FAMILY view & PIN task/koin list verified at 1920×1080');

    await checkShop(cdp, 'shop', () => evidence('wall-shop-1920x1080'));
    for (const { person, pin, shot } of house.shoppers ?? []) {
      await openFamilyBoard(cdp, baseUrl);
      await openPinPad(cdp, person);
      await enterPin(cdp, pin);
      await checkShop(cdp, shot, () => evidence(`wall-${shot}-1920x1080`));
      if (!(await cdp.eval<boolean>(`document.querySelector('.koin-more') !== null`))) throw new Error(`[${shot}] No reward shows a "more to go" bar.`);
    }
    console.log('✓ The shop verified at 1920×1080');

    // 4. THE HOUSE (2-floor sample Map)
    await cdp.navigate(`${baseUrl}/panel`, 700);
    await cdp.eval(`(() => {
      const btn = document.querySelector('[data-wall-door="house"]') || Array.from(document.querySelectorAll('button')).find(b => /THE HOUSE/i.test(b.textContent || ''));
      if (!btn) throw new Error('THE HOUSE button not found');
      btn.click();
    })()`);
    await Bun.sleep(2600);
    const mapHasSvg = await cdp.eval<boolean>(`document.querySelectorAll('svg').length > 0`);
    if (!mapHasSvg) throw new Error('THE HOUSE view rendered zero SVGs');
    await evidence('wall-map-1920x1080');
    if (writeScreenshots) await cdp.screenshot(join(ROOT, 'docs/screenshots/wall-map.png'));
    await assertWall(cdp, 'the-house-map');
    console.log('✓ THE HOUSE (2-floor Marauder’s Map) verified at 1920×1080');

    // 5. Return Home -> Note drawing pad + Timer start sheet -> running timer pill/card
    await cdp.navigate(`${baseUrl}/panel`, 900);
    await cdp.eval(`(() => {
      const noteEl = document.querySelector('[data-place="note"] button');
      if (!noteEl || typeof noteEl.click !== 'function') throw new Error('Note pad button not found');
      noteEl.click();
    })()`);
    await cdp.waitFor(`document.querySelector('[data-wall-view="note"]') !== null`, 5_000);
    await Bun.sleep(500);
    await evidence('wall-note-1920x1080');
    await assertWall(cdp, 'note-drawing-pad');
    console.log('✓ Full-screen Note drawing pad verified at 1920×1080');

    await cdp.navigate(`${baseUrl}/panel`, 900);
    await cdp.eval(`(() => {
      const timerBtn = document.querySelector('[data-timer-start="button"]') || Array.from(document.querySelectorAll('button')).find(b => /timer/i.test(b.textContent || '') || /timer/i.test(b.getAttribute('aria-label') || ''));
      if (!timerBtn) throw new Error('Header TIMER button not found');
      timerBtn.click();
    })()`);
    await cdp.waitFor(`document.querySelector('[data-timer-start="sheet"]') !== null`, 5_000);
    await Bun.sleep(400);
    await evidence('wall-timer-sheet-1920x1080');
    await assertWall(cdp, 'timer-start-sheet-open');
    await cdp.eval(`(() => {
      const presetNameBtn = document.querySelector('[data-timer-start="name"][data-name="dinner"]') || document.querySelector('[data-timer-start="name"]');
      if (!presetNameBtn) throw new Error('Timer preset name button not found in TIMER sheet');
      presetNameBtn.click();
    })()`);
    await Bun.sleep(100);
    await cdp.eval(`(() => {
      const digitBtn = document.querySelector('[data-timer-start="sheet"] .wall-kit-pad-key[data-key="5"]');
      const startBtn = document.querySelector('[data-timer-start="start"]');
      const lengthPresetBtn = document.querySelector('[data-timer-start="length"][data-minutes="5"]') || document.querySelector('[data-timer-start="length"]');
      if (digitBtn && startBtn) {
        digitBtn.click();
      } else if (lengthPresetBtn) {
        lengthPresetBtn.click();
      } else {
        throw new Error('Neither number pad + START nor length preset button found in TIMER sheet');
      }
    })()`);
    await Bun.sleep(100);
    await cdp.eval(`(() => {
      const startBtn = document.querySelector('[data-timer-start="start"]');
      if (startBtn && !startBtn.hasAttribute('disabled')) {
        startBtn.click();
      }
    })()`);
    await cdp.waitFor(
      `document.querySelector('[data-timer-start="sheet"]') === null && (document.querySelector('[data-timers="pill"]') !== null || document.querySelector('[data-timers="pop"]') !== null)`,
      5_000,
    );
    await Bun.sleep(600);
    await evidence('wall-timer-running-1920x1080');
    await assertWall(cdp, 'timer-start-sheet');
    console.log('✓ TIMER start sheet & running timer pill/card verified at 1920×1080');

    // 6. The Daily Burrow front page (5 quiet minutes on the home board during daytime hours)
    const { identifier } = await cdp.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const RealDate = Date;
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago';
        const houseDate = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new RealDate());
        const base = new RealDate(houseDate + 'T20:00:00.000Z');
        const startReal = RealDate.now();
        let offset = 0;
        window.__advanceFrontClock = (ms) => { offset += ms; };
        function MockDate(...args) {
          if (args.length === 0) return new RealDate(base.getTime() + (RealDate.now() - startReal) + offset);
          return new RealDate(...args);
        }
        MockDate.now = () => base.getTime() + (RealDate.now() - startReal) + offset;
        MockDate.parse = RealDate.parse;
        MockDate.UTC = RealDate.UTC;
        MockDate.prototype = RealDate.prototype;
        window.Date = MockDate;

        // Keep panel observation timestamps aligned with MockDate so weather and calendar are never marked future/stale
        const origFetch = window.fetch.bind(window);
        window.fetch = async (input, init) => {
          const res = await origFetch(input, init);
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (url.endsWith('/api/panel')) {
            try {
              const clone = res.clone();
              const data = await clone.json();
              const iso = new MockDate().toISOString();
              if (data?.blocks?.map?.weather) {
                if (data.blocks.map.weather.now) {
                  data.blocks.map.weather.now.observed_at = iso;
                  data.blocks.map.weather.now.stale = false;
                }
                data.blocks.map.weather.forecast_at = iso;
              }
              if (data?.blocks?.calendar) {
                data.blocks.calendar.synced_at = iso;
                data.blocks.calendar.stale = false;
                if (Array.isArray(data.blocks.calendar.feeds)) {
                  for (const f of data.blocks.calendar.feeds) f.last_synced_at = iso;
                }
              }
              return new Response(JSON.stringify(data), {
                status: res.status,
                statusText: res.statusText,
                headers: res.headers,
              });
            } catch {}
          }
          return res;
        };
      })()`,
    });
    await cdp.navigate(`${baseUrl}/panel`, 900);
    await cdp.eval(`window.__advanceFrontClock(6 * 60_000)`);
    await Bun.sleep(1300);
    await cdp.waitFor(`document.querySelector('[data-front="layer"]') !== null`, 5_000);
    // Wait for all image/SVG assets inside .wall-front to finish loading and ensure any demo video overlay displays its illustrated still/poster
    await cdp.waitFor(
      `(() => {
        const front = document.querySelector('.wall-front');
        if (!front) return false;
        const imgs = Array.from(front.querySelectorAll('img'));
        if (imgs.length === 0) return false;
        if (!imgs.every((img) => img.complete && img.naturalWidth > 0)) return false;
        const plateImg = front.querySelector('.wall-front-plate img');
        for (const v of Array.from(front.querySelectorAll('video'))) {
          if (plateImg && plateImg.getAttribute('src') && !v.getAttribute('poster')) {
            v.setAttribute('poster', plateImg.getAttribute('src') || '');
          }
          // In headless Chrome (--disable-gpu), tiny synthetic MP4 streams can paint a flat block over the illustrated still;
          // hiding the overlay once loaded ensures the lead illustration renders visibly in static screenshots.
          v.style.opacity = '0';
        }
        return Boolean(plateImg && plateImg.complete && plateImg.naturalWidth > 0);
      })()`,
      8_000,
    );
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await evidence('daily-burrow-1920x1080');
    if (writeScreenshots) await cdp.screenshot(join(ROOT, 'docs/screenshots/daily-burrow.png'));
    await assertWall(cdp, 'daily-burrow-front-page');
    await assertFrontUncut(cdp, 'daily-burrow-front-page');
    // The kit's masthead picture hides the family's own title: fail the picture, as a file that will not load does, and the title is set in type (#210).
    await cdp.eval(`document.querySelector('.wall-front-masthead')?.dispatchEvent(new Event('error'))`);
    await cdp.waitFor(`document.querySelector('.wall-front-name') !== null`, 5_000);
    await evidence('daily-burrow-text-masthead-1920x1080');
    await assertWall(cdp, 'daily-burrow-text-masthead');
    await assertFrontUncut(cdp, 'daily-burrow-text-masthead');
    console.log('✓ The Daily Burrow front page verified at 1920×1080');

    // 7. Mobile portal `/` at 390x844
    await cdp.setViewport(390, 844, true);
    await cdp.navigate(`${baseUrl}/`, 800);
    cdp.assertClean('portal-mobile-390x844');
    await evidence('portal-390x844');
    console.log('✓ Family portal `/` verified at 390×844');
  }
}

type Login = { username: string; password: string };

/** The coins on the page that are drawn: one inside a closed list has no box. */
const COINS_SHOWN = `Array.from(document.querySelectorAll('.coin')).filter((coin) => coin.getClientRects().length > 0)`;

/** Each coin on the page that is missing its picture, or runs past the page's side or the button or card it stands in (#226). */
const COINS_WRONG = `${COINS_SHOWN}.flatMap((coin) => {
  const { left, right } = coin.getBoundingClientRect();
  const drawn = coin.querySelector('.coin-picture > img');
  const holder = coin.closest('.btn, .card')?.getBoundingClientRect();
  return [
    drawn && drawn.complete && drawn.naturalWidth > 0 ? '' : 'no picture by "' + coin.textContent + '"',
    left < 0 || right > innerWidth ? '"' + coin.textContent + '" runs off the page' : '',
    holder && (left < holder.left || right > holder.right) ? '"' + coin.textContent + '" runs out of its box' : '',
  ].filter(Boolean);
})`;

/** Signs the browser in to the portal, and answers where `child` is found there. */
async function signInToPortal(cdp: CdpSession, baseUrl: string, login: Login, child: Login): Promise<{ id: string; slug: string }> {
  await cdp.navigate(`${baseUrl}/`);
  return cdp.eval(`(async () => {
    const res = await fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: ${JSON.stringify(JSON.stringify({ username: login.username, secret: login.password }))} });
    if (!res.ok) throw new Error('sign in: ' + res.status);
    const people = await (await fetch('/api/people')).json();
    const { id, slug } = people.find((person) => person.username === ${JSON.stringify(child.username)});
    return { id, slug };
  })()`);
}

/** One portal page with a coin on it. `pick` is the kid to pick there first, for what the page shows only then. */
type CoinPage = { name: string; path: string; pick?: string };

/** Opens a coin page, saves its picture at the longest amount on it, and fails on a coin drawn wrong. */
async function checkCoinPage(cdp: CdpSession, baseUrl: string, page: CoinPage, context: string, evidenceDir: string): Promise<void> {
  await cdp.navigate(`${baseUrl}${page.path}`);
  if (page.pick) {
    const kid = JSON.stringify(`[data-koin-girl="${page.pick}"]`);
    await cdp.waitFor(`document.querySelector(${kid}) !== null`, 10_000);
    await cdp.eval(`document.querySelector(${kid}).click()`);
    await cdp.waitFor(`document.querySelector('.koin-history, .koin-pay') !== null`, 10_000);
    await cdp.eval(`document.querySelectorAll('.koin-history').forEach((story) => { story.open = true; })`);
  }
  await cdp.waitFor(`${COINS_SHOWN}.length > 0`, 10_000);
  await cdp.eval(`${COINS_SHOWN}.sort((a, b) => b.textContent.length - a.textContent.length)[0].scrollIntoView({ block: 'center' })`);
  await Bun.sleep(200);
  await cdp.screenshot(join(evidenceDir, `${context}.png`));
  const wrong = await cdp.eval<string[]>(COINS_WRONG);
  if (wrong.length > 0) throw new Error(`[${context}] ${wrong.join('; ')}`);
  cdp.assertClean(context);
}

/** The coin's picture at the portal's balances and prices, on a phone and at the desk, signed in as a child and as a parent (#226). */
async function drivePortalCoins(cdp: CdpSession, baseUrl: string, { child, parent }: { child: Login; parent: Login }, evidenceDir: string): Promise<void> {
  for (const [who, login] of Object.entries({ child, parent })) {
    const { id, slug } = await signInToPortal(cdp, baseUrl, login, child);
    const both: CoinPage[] = [{ name: 'family', path: '/family' }, { name: 'profile', path: `/family/${encodeURIComponent(slug)}` }];
    const own: CoinPage[] = who === 'child'
      ? [{ name: 'home', path: '/' }, { name: 'tasks', path: '/tasks' }]
      : ['asks', 'give', 'pay', 'shop', 'earners'].map((tab) => ({ name: `coin-${tab}`, path: `/wall-settings/coin/${tab}`, pick: tab === 'give' || tab === 'pay' ? id : undefined }));
    for (const [width, height] of [[390, 844], [1280, 800]] as const) {
      await cdp.setViewport(width, height, width < 600);
      for (const page of [...both, ...own]) await checkCoinPage(cdp, baseUrl, page, `portal-${who}-${page.name}-${width}x${height}`, evidenceDir);
    }
  }
  console.log('✓ The coin beside every portal balance and price verified at 390×844 and 1280×800');
}

/** The hidden sets whose home board is opened and pictured: Tasks, and with it the Photo, whose Verse steps around the note (#284); the left column; the right one, whose Tasks steps around it (#285). */
const HIDDEN_SETS = [['tasks'], ['tasks', 'photo'], ['today', 'music'], ['photo', 'verse']] as const;

/** The home board with blocks hidden: signed in as a parent, saves each set, opens the wall and takes its picture, then shows every block again. */
async function driveHiddenBlocks(cdp: CdpSession, baseUrl: string, parent: Login, evidenceDir: string): Promise<void> {
  await cdp.setViewport(1920, 1080, false);
  await signInToPortal(cdp, baseUrl, parent, parent);
  const hide = (hidden: readonly string[]) => cdp.eval(`(async () => {
    const res = await fetch('/api/wall-settings/blocks', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: ${JSON.stringify(JSON.stringify({ hidden }))} });
    if (!res.ok) throw new Error('hide blocks: ' + res.status);
  })()`);
  for (const hidden of HIDDEN_SETS) {
    const context = `wall-home-no-${hidden.join('-')}`;
    await hide(hidden);
    await cdp.navigate(`${baseUrl}/panel`, 1100);
    // The panel's answer is drawn: the dinner goes with Today, the countdown with Tasks.
    await cdp.waitFor(`document.querySelector('[data-place="${(hidden as readonly string[]).includes('today') ? 'countdown' : 'dinner'}"]') !== null`, 10_000);
    await cdp.screenshot(join(evidenceDir, `${context}.png`));
    await assertWall(cdp, context);
    const still = await cdp.eval<string[]>(`${JSON.stringify(hidden)}.filter((id) => document.querySelector('[data-wall-block="' + id + '"]') !== null)`);
    if (still.length > 0) throw new Error(`[${context}] still on the wall: ${still.join(', ')}`);
    const wrong = await cdp.eval<string[]>(BLOCKS_WRONG);
    if (wrong.length > 0) throw new Error(`[${context}] The blocks:\n  ${wrong.join('\n  ')}`);
  }
  await hide([]);
  console.log('✓ /panel home board verified with Tasks hidden, with Tasks and the photo hidden, and with each side column hidden');
}

/** The perch's trigger that this width shows: the page holds one for the phone and one for the desk. */
const PERCH_TRIGGER = `Array.from(document.querySelectorAll('.perch-trigger')).find((el) => el.getClientRects().length > 0)`;

/** What is wrong with the perch as it stands (#252): `badge` is what its count must read ('' for no count), `open` whether its popover shows. */
const perchWrong = (badge: string, open: boolean) => `(() => {
  const trigger = ${PERCH_TRIGGER};
  if (!trigger) return ['no trigger on the page'];
  const box = trigger.getBoundingClientRect(), count = trigger.querySelector('.perch-count'), drawn = count?.getBoundingClientRect();
  const popover = trigger.nextElementSibling, pop = popover.getBoundingClientRect(), phone = innerWidth < 1100;
  return [
    (count?.textContent ?? '') === ${JSON.stringify(badge)} ? '' : 'the badge reads "' + (count?.textContent ?? '') + '"',
    trigger.querySelector('.perch-icon')?.getClientRects().length ? '' : 'no icon',
    box.width >= 44 && box.height >= 44 ? '' : 'the trigger is ' + box.width + 'x' + box.height,
    phone && (box.top < 0 || box.bottom > 44) ? 'the trigger leaves the top band: ' + box.top + ' to ' + box.bottom : '',
    drawn && (drawn.left < box.left || drawn.right > box.right || drawn.top < box.top || drawn.bottom > box.bottom) ? 'the badge leaves the trigger' : '',
    popover.matches(':popover-open') === ${open} && trigger.getAttribute('aria-expanded') === '${open}' ? '' : 'the popover should be ${open ? 'open' : 'closed'}',
    ${open} && (pop.width === 0 || pop.left < 0 || pop.right > innerWidth || pop.top < 0 || pop.bottom > innerHeight) ? 'the popover runs off the page' : '',
    ${open} && pop.top < box.bottom && pop.bottom > box.top ? 'the popover covers its trigger' : '',
  ].filter(Boolean);
})()`;

/**
 * The perch, opened, then closed by each road there is, with focus where it belongs (#253). Esc, the clicks and the taps
 * on the perch and outside it are real input; the link to another page and Back are done by script.
 */
async function drivePerchCloses(cdp: CdpSession, { hasLetters, touch }: { hasLetters: boolean; touch: boolean }, context: string): Promise<void> {
  const focusIn = hasLetters ? "popover.querySelector('.perch-line')" : 'popover';
  const settled = (open: boolean) => `(() => {
    const trigger = ${PERCH_TRIGGER}, popover = trigger?.nextElementSibling;
    return trigger && popover.matches(':popover-open') === ${open} && trigger.getAttribute('aria-expanded') === '${open}'
      && document.activeElement === ${open ? focusIn : 'trigger'};
  })()`;
  const press = (x: number, y: number) => (touch ? cdp.tapAt(x, y) : cdp.clickAt(x, y));
  /** True soon, and still true a moment later: a tap's late mouse events could still move the focus. */
  const holds = async (predicate: string) => {
    try {
      await cdp.waitFor(predicate, 3_000);
      await Bun.sleep(150);
      return await cdp.eval<boolean>(predicate);
    } catch {
      return false;
    }
  };
  const must = async (what: string, predicate: string) => {
    if (await holds(predicate)) return;
    const focus = await cdp.eval<string>(`document.activeElement?.outerHTML.slice(0, 120) ?? 'nothing'`);
    throw new Error(`[${context}] the perch, ${what}: not as it should be (focus on ${focus})`);
  };
  const centre = (el: string) => cdp.eval<[number, number]>(`(() => { const box = ${el}.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; })()`);
  const open = async () => {
    await press(...await centre(PERCH_TRIGGER));
    await must('opened', settled(true));
  };

  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: touch });
  await cdp.waitFor(`(document.querySelector('.perch-count') !== null) === ${hasLetters}`);
  await open();
  await cdp.pressEscape();
  await must('closed by Esc', settled(false));
  await open();
  // The page's own edge, where nothing takes a click.
  await press(...await cdp.eval<[number, number]>('[innerWidth - 3, innerHeight / 2]'));
  await must('closed by a click outside', settled(false));
  await open();
  await press(...await centre(PERCH_TRIGGER));
  await must('closed by its trigger', settled(false));
  // A page further on, then the browser's own Back with the perch open.
  await cdp.eval(`Array.from(document.querySelectorAll('a[href="/tasks"]')).find((el) => el.getClientRects().length > 0).click()`);
  await must('on another page', `location.pathname === '/tasks'`);
  await open();
  await cdp.eval('history.back()');
  await must('closed by Back', `location.pathname === '/' && ${settled(false)}`);
  if (hasLetters) {
    await open();
    await press(...await centre(`${PERCH_TRIGGER}.nextElementSibling.querySelector('.perch-line')`));
    await must('closed by its letters line, on the Owlery', `location.pathname === '/owlery' && ${settled(false)}`);
  }
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  cdp.assertClean(context);
}

/** The perch closed and open, on a phone and at the desk, for the child with the most letters and for one with none (#252), then closed each way (#253). */
async function drivePerch(cdp: CdpSession, baseUrl: string, { child, quiet }: { child: Login; quiet: Login }, evidenceDir: string): Promise<void> {
  for (const [who, login, badge] of [['many', child, '99+'], ['none', quiet, '']] as const) {
    await signInToPortal(cdp, baseUrl, login, child);
    for (const [width, height] of [[390, 844], [1280, 800]] as const) {
      await cdp.setViewport(width, height, width < 600);
      await cdp.navigate(`${baseUrl}/`);
      // An unanswered perch looks quiet too, so wait for the answer itself.
      await cdp.waitFor(`performance.getEntriesByType('resource').some((entry) => new URL(entry.name).pathname === '/api/perch' && entry.responseEnd > 0)`);
      if (badge) await cdp.waitFor(`document.querySelector('.perch-count') !== null`);
      for (const open of [false, true]) {
        const context = `portal-perch-${who}-${open ? 'open' : 'closed'}-${width}x${height}`;
        if (open) await cdp.eval(`${PERCH_TRIGGER}.click()`);
        await Bun.sleep(300);
        await cdp.screenshot(join(evidenceDir, `${context}.png`));
        const wrong = await cdp.eval<string[]>(perchWrong(badge, open));
        if (wrong.length > 0) throw new Error(`[${context}] ${wrong.join('; ')}`);
        cdp.assertClean(context);
      }
      await cdp.navigate(`${baseUrl}/`);
      await drivePerchCloses(cdp, { hasLetters: badge !== '', touch: width < 600 }, `portal-perch-${who}-closes-${width}x${height}`);
    }
  }
  console.log('✓ The perch, closed and open, and each way it closes, verified at 390×844 and 1280×800');
}

async function renderSocialPreview(cdp: CdpSession): Promise<void> {
  await cdp.setViewport(1280, 640, false);
  const svgContent = readFileSync(join(ROOT, 'docs/social-preview.svg'), 'utf8');
  const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><html><head><style>*{margin:0;padding:0;box-sizing:border-box;}body{width:1280px;height:640px;overflow:hidden;}</style></head><body>${svgContent}</body></html>`,
  )}`;
  await cdp.send('Page.navigate', { url: dataUrl });
  await Bun.sleep(500);
  await cdp.screenshot(join(ROOT, 'docs/social-preview.png'));
  console.log('✓ Rendered docs/social-preview.png at 1280×640');
}

/** Runs `drive` with a fresh headless Chrome, and closes it after. */
async function withChrome(drive: (cdp: CdpSession) => Promise<void>): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), 'burrow-wall-chrome-'));
  let proc: ReturnType<typeof Bun.spawn> | undefined;
  try {
    const chrome = await launchChrome(profile);
    proc = chrome.proc;
    const cdp = await CdpSession.connect(chrome.wsUrl);
    await drive(cdp);
    cdp.close();
  } finally {
    if (proc) {
      proc.kill();
      await proc.exited;
    }
    rmSync(profile, { recursive: true, force: true });
  }
}

/** `bun run stress --look <look>`, up and answering on this computer. */
async function startStressRun(look: string): Promise<{ url: string; stop: () => Promise<void> }> {
  // A run someone else left there would answer for ours.
  refuseTakenPort('127.0.0.1');
  const proc = Bun.spawn(['bun', 'tools/stress.ts', '--look', look], {
    cwd: ROOT,
    // The browser is on this computer, and the timer it starts is a wall write.
    env: { ...process.env, BURROW_HOST: '127.0.0.1', BURROW_WALL_NETS: '127.0.0.1,::1' },
    stdout: 'ignore',
    stderr: 'inherit',
  });
  const stop = async () => {
    proc.kill();
    await proc.exited;
  };
  const url = `http://127.0.0.1:${STRESS_PORT}`;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`The stress run for "${look}" stopped before it answered.`);
    if (await fetch(`${url}/healthz`).then((res) => res.ok, () => false)) return { url, stop };
    await Bun.sleep(150);
  }
  await stop();
  throw new Error(`Timed out waiting for the stress run for "${look}"`);
}

/** The wall against the stress family, once per look pack. Every look is tried before a failure is told. */
async function verifyStress(shotsDir: string): Promise<void> {
  const family = JSON.parse(readFileSync(join(ROOT, 'data/family.stress.json'), 'utf8')) as { members: (Login & { name: string; pin: string; role: string; earnsKoin?: boolean })[] };
  const earners = family.members.filter((member) => member.earnsKoin);
  const child = earners[0]!, quiet = earners.at(-1)!, parent = family.members.find((member) => member.role === 'admin')!;
  const { name: person, pin } = child;
  // The first child can afford everything. These see "more to go" with 9,999, 4,040 and 1 of 10,000 (STRESS_BALANCES, in the same order).
  const shoppers = ([['nearly', earners[1]!], ['partly', earners[3]!], ['barely', quiet]] as const).map(([howClose, member]) => ({ person: member.name, pin: member.pin, shot: `shop-${howClose}` }));
  const failures: string[] = [];
  for (const look of loadLooks().values()) {
    console.log(`\n${look.title} (${look.id})`);
    const evidenceDir = join(shotsDir, look.id);
    try {
      const run = await startStressRun(look.id);
      try {
        await withChrome(async (cdp) => {
          await driveHouse(cdp, run.url, { person, pin, theme: look.theme, shoppers }, { allViews: true, writeScreenshots: false, evidenceDir });
          await drivePortalCoins(cdp, run.url, { child, parent }, evidenceDir);
          await drivePerch(cdp, run.url, { child, quiet }, evidenceDir);
          await driveHiddenBlocks(cdp, run.url, parent, evidenceDir);
        });
      } finally {
        await run.stop();
      }
      console.log(`✓ Screenshots in ${evidenceDir}`);
    } catch (error) {
      failures.push(`${look.id}: ${(error as Error).message}`);
      console.error(`✗ ${failures.at(-1)}`);
    }
  }
  if (failures.length > 0) throw new Error(`The stress family breaks the wall in ${failures.length} look(s):\n  ${failures.join('\n  ')}`);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const writeScreenshots = args.has('--screenshots');
  const evidenceDir = process.env.BURROW_EVIDENCE_DIR ? resolve(process.env.BURROW_EVIDENCE_DIR) : null;

  if (!existsSync(join(ROOT, 'client/dist/index.html'))) {
    const build = Bun.spawnSync(['bun', 'run', 'build'], { cwd: ROOT, stdout: 'inherit', stderr: 'inherit' });
    if (build.exitCode !== 0) throw new Error('bun run build failed');
  }

  if (args.has('--stress')) return verifyStress(evidenceDir ?? join(ROOT, 'var/stress-shots'));

  process.env.BURROW_DEMO_MODE = 'on';
  const tmp = mkdtempSync(join(tmpdir(), 'burrow-wall-browser-'));
  let tempServer: { url: string; stop: () => void } | null = null;
  try {
    const baseUrl = process.env.BURROW_WALL_VERIFY_URL || (tempServer = await startTempServer(tmp)).url;
    await withChrome(async (cdp) => {
      await driveHouse(cdp, baseUrl, { person: 'Maya', pin: '1111' }, { allViews: args.has('--all-views'), writeScreenshots, evidenceDir });
      if (writeScreenshots && existsSync(join(ROOT, 'docs/social-preview.svg'))) await renderSocialPreview(cdp);
    });
  } finally {
    tempServer?.stop();
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await main();
}

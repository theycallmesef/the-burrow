import { existsSync, readFileSync, statSync } from 'node:fs';
import { ankiMark } from './modules/scriptorium/anki-state.ts';
import { studySwitched } from './modules/scriptorium/study/state.ts';
import { join } from 'node:path';
import { readRequestBody, type JsonBodyOptions } from './lib/request-body.ts';
import type { DB } from './db.ts';
import { openDb, defaultDbPath } from './db.ts';
import { allMigrations, MODULES, navigation } from './modules/index.ts';
import { audit, recentAudit } from './audit.ts';
import { recentSaves, wallSettingsFor } from './wall-settings.ts';
import { blocksStatus, hiddenBlocks, setHiddenBlocks } from './wall-blocks.ts';
import type { IconRole } from '../shared/icon-roles.ts';
import { checkHidden } from '../shared/wall-blocks.ts';
import { activityForUser, personEditMeta, handleAdmin } from './admin.ts';
import { ANSWERED_AS_HEADER } from '../shared/answered-as.ts';
import {
  actorPerson,
  agentPerson,
  answeredAsFor,
  getUser,
  hasScope,
  isAdmin,
  keeperByProxy,
  currentUsers,
  login,
  logout,
  requireScope,
  resolveActor,
  sessionIdFor,
  prepareSessionRequest,
  updateOwnProfile,
  type Actor,
  type UserPatch,
} from './auth.ts';
import { badRequest, errorResponse, forbidden, json, matchPath, notFound } from './lib/http.ts';
import { now } from './lib/ids.ts';
import { getMedia, storeMedia } from './media.ts';
import { perchFor } from './perch.ts';
import { mayHearVoice } from './modules/owlery/index.ts';
import { maySeeCardMedia } from './modules/scriptorium/index.ts';
import { readSkin } from './seed.ts';
import { activeLook, isThemeWord, type LookPack } from './looks.ts';
import { brandingOf, skinDelta, type HouseBranding, type Skin } from '../shared/skin.ts';
import { hasUntrustedProxyHeader, inNets } from './lib/nets.ts';
import { houseTimeZone } from './modules/calendar/time.ts';
import { isDemoMode, isMapDemo, withRequestDemoMode } from './demo/index.ts';
import { houseStamp, isStamp, startStamp } from './stamp.ts';
import { noteWallRead, wallSeen } from './wall-seen.ts';
import { WALL_ID_HEADER, type WallSeenAnswer } from '../shared/wall-seen.ts';

/**
 * EVERY module that can put a media id in its own tables, and its verdict on
 * who may fetch those bytes (ISC-533).
 *
 * The list is the point. A module that stores a media reference and is missing
 * from here is a private file served to anyone with `core:read` — which is
 * exactly what happened to the Owlery's voice letters — so a test asserts this
 * list covers every media-bearing column in the schema. Adding a module with
 * media means adding a line here, deliberately, and saying who may hear it.
 *
 * `null` means "I do not reference this id"; a module abstains rather than
 * voting to allow. Where several modules claim one hash the STRICTEST verdict
 * wins, so a deck's open card art can never unlock a child's private recording
 * that happens to share its bytes.
 */
export const MEDIA_GATES: {
  module: string;
  may: (db: DB, actor: Actor, mediaId: string) => boolean | null;
}[] = [
  { module: 'owlery', may: mayHearVoice },
  { module: 'scriptorium', may: maySeeCardMedia },
];
import { namePeople } from './lib/guests.ts';
import { encodeStatic } from './lib/static-encoding.ts';
import type { BurrowModule, Ctx, SeasonCtx } from './module.ts';

/** What every surface paints: the season's name and the `data-theme` word. */
export type HouseSeason = { name: string; theme: string };

/** Everyday as the chosen look paints it (BURROW_THEME): still no season, so the name stays `base`. */
export function everydayOf(look: LookPack = activeLook()): HouseSeason {
  return { name: 'base', theme: look.theme };
}

/**
 * The house season for one viewer, asked of the registered modules in order
 * (the contract's `season` hook); the first answer wins and no answer is
 * Everyday: the look BURROW_THEME chose, or the default. A malformed answer is
 * a module bug: it is logged with the module's name and the house falls back to
 * Everyday rather than serve a broken page.
 */
export function houseSeason(
  db: DB,
  viewer: Omit<SeasonCtx, 'db'>,
  mods: readonly BurrowModule[] = MODULES,
  everyday: HouseSeason = everydayOf(),
): HouseSeason {
  for (const m of mods) {
    const answer = m.season?.({ db, ...viewer });
    if (!answer) continue;
    const theme = answer.look ?? answer.name;
    if (!isThemeWord(answer.name) || !isThemeWord(theme)) {
      console.error(`[burrow] module ${m.id} answered a season that is not a theme word`, answer);
      return everyday;
    }
    return { name: answer.name, theme };
  }
  return everyday;
}

/**
 * Who the served `index.html` is painted for (Christmas ISC-43, D-season): the
 * person her session cookie names, asked exactly as `/api/session` asks, so the
 * first paint is the theme her session will carry. The wall's pages are the
 * house's, never a person's, whoever's cookie the screen holds. No cookie, a
 * stale or unknown one, or a request carrying a token is nobody in particular:
 * the house's own look. A request with an Authorization header never reaches
 * `resolveActor` here, because only its Bearer path can refuse a request or
 * stamp a token's use; for a cookie it reads exactly what `/api/session` reads.
 */
export function documentViewer(db: DB, req: Request, path: string, today: Date): Omit<SeasonCtx, 'db'> {
  const nobody = { userId: null, family: false, today };
  if (path === '/panel' || path.startsWith('/panel/')) return { userId: null, family: true, today };
  if (req.headers.has('authorization')) return nobody;
  const actor = resolveActor(db, req);
  if (actor.kind !== 'user') return nobody;
  return { userId: actor.user.id, family: actor.user.role !== 'guest', today };
}

const CLIENT_DIST = join(import.meta.dir, '..', 'client', 'dist');

/** The skin as served: only the words that differ from the default, and no field at all when none do. */
function servedSkin(skin: Skin): { skin?: Partial<Skin> } {
  const delta = skinDelta(skin);
  return Object.keys(delta).length ? { skin: delta } : {};
}

/** The branding words and the served skin, from one reading of the family config, with the active look's badges and icons. */
function brandedSkin(skin: Skin): { branding: HouseBranding; skin?: Partial<Skin>; badges?: Record<string, string>; icons?: IconRole[] } {
  // The active look's avatar badges (id → accessible label): a glyph `badge:<id>` draws /look/badges/<id>.svg.
  // Its icons: the roles it redraws, each at /look/icons/<role>.svg.
  const { badges, icons } = activeLook();
  return { branding: brandingOf(skin), ...servedSkin(skin), ...(Object.keys(badges).length ? { badges: { ...badges } } : {}), ...(icons.length ? { icons: [...icons] } : {}) };
}

export function createApp(dbPath = defaultDbPath()): {
  db: DB;
  arcade: null;
  fetch: (req: Request, ip?: string, secure?: boolean) => Promise<Response>;
} {
  const db = openDb(dbPath, allMigrations());
  startStamp(db);
  return {
    db,
    arcade: null,
    fetch: async (req, ip = '127.0.0.1', secure = false) => {
      let response: Response;
      try {
        const legacyClears = prepareSessionRequest(req, secure);
        response = await handle(db, req, ip, secure);
        for (const cookie of legacyClears) if (!response.headers.getSetCookie().includes(cookie)) response.headers.append('set-cookie', cookie);
      } catch (err) {
        // `handle` answers its own throws; this catches one from outside it, so even that answer leaves stamped.
        response = errorResponse(err);
      }
      return stampAnswer(req, response);
    },
  };
}

/**
 * Every answer under `/api/` names who it was produced for (smooth pass round 3, A1), written here where the answer
 * leaves: the stamp `resolveActor` recorded for this request, or the neutral value when none was resolved (the 421,
 * the cross-origin and Origin refusals, the sign-in answer, the wall's Cloudflare 404, a bad token). Nothing else
 * about the answer changes. A response whose headers cannot be changed is copied once to carry it.
 */
function stampAnswer(req: Request, response: Response): Response {
  let path: string;
  try { path = new URL(req.url).pathname; } catch { return response; }
  if (!path.startsWith('/api/')) return response;
  const value = answeredAsFor(req);
  try {
    response.headers.set(ANSWERED_AS_HEADER, value);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    copy.headers.set(ANSWERED_AS_HEADER, value);
    return copy;
  }
}

/**
 * A same-origin gate on every mutation.
 *
 * SameSite cannot isolate sibling subdomains. Fetch metadata guards reads as
 * well as writes; this Origin check remains an independent mutation guard.
 */
function checkOrigin(req: Request): void {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  const origin = req.headers.get('origin');
  if (!origin) return; // non-browser client (an agent with a bearer token)
  const host = req.headers.get('host');
  try {
    if (new URL(origin).host !== host) throw forbidden('cross-site request refused');
  } catch {
    throw forbidden('bad origin');
  }
}

async function handle(
  db: DB,
  req: Request,
  ip: string,
  secure: boolean,
): Promise<Response> {
  const allowedHosts = process.env.BURROW_ALLOWED_HOSTS;
  if (allowedHosts !== undefined) {
    const allowed = allowedHosts
      .split(',')
      .map((host) => host.trim().toLowerCase());
    const host = req.headers.get('host');
    if (!host || !allowed.includes(host.toLowerCase())) {
      return json(
        { error: 'misdirected_request', message: 'that host is not allowed' },
        { status: 421 },
      );
    }
  }

  const url = new URL(req.url);
  const path = url.pathname;

  try {
    if (path === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
      return json({ ok: true });
    }
    if (path.startsWith('/api/')) {
      const site = req.headers.get('sec-fetch-site');
      if (site === 'same-site' || site === 'cross-site') throw forbidden('cross-origin API request refused');
    }
    if (path.startsWith('/api/')) {
      checkOrigin(req);
      return await withRequestDemoMode(() => api(db, req, url, ip, secure));
    }
    // The sign-in page and the first paint wear the house season (D-season),
    // asked only when index.html is what is served, and in the viewer's own
    // look, so someone who picked Evergreen never flashes Fireside first.
    // Text files on the allowlist go out compressed (smooth pass ISC-64);
    // the document, images, and the API above are untouched.
    return encodeStatic(req, staticFile(path, CLIENT_DIST, () => houseSeason(db, documentViewer(db, req, path, new Date())).theme));
  } catch (err) {
    return errorResponse(err);
  }
}

async function api(db: DB, req: Request, url: URL, ip: string, secure: boolean): Promise<Response> {
  const path = url.pathname;
  const body = <T,>(options?: JsonBodyOptions): Promise<T> => readRequestBody<T>(req, options);

  if (path === '/api/session' && req.method === 'POST') {
    const b = await body<{ username: string; secret: string }>();
    if (!b?.username || typeof b.secret !== 'string') throw badRequest('username and secret');
    const { user, cookie } = await login(
      db,
      b.username,
      b.secret,
      ip,
      req.headers.get('user-agent'),
      secure,
    );
    audit(db, { kind: 'user', user, scopes: [] }, 'session.login', user.id, {});
    return json(
      { id: user.id, name: user.name, username: user.username, glyph: user.glyph, role: user.role },
      { headers: { 'set-cookie': cookie } },
    );
  }

  if (path === '/api/session' && req.method === 'DELETE') {
    const actor = resolveActor(db, req);
    if (actor.kind === 'user') audit(db, actor, 'session.logout', actor.user.id, {});
    const response = json({ ok: true });
    for (const cookie of logout(db, req, secure)) response.headers.append('set-cookie', cookie);
    return response;
  }

  if (
    (path === '/api/panel' || path.startsWith('/api/panel/')) &&
    req.headers.has('cf-connecting-ip')
  ) {
    throw notFound();
  }
  if ((path === '/api/panel' || path.startsWith('/api/panel/')) && hasUntrustedProxyHeader(req)) {
    throw notFound();
  }

  const actor = resolveActor(db, req);

  // This exit must precede the Keeper gate: while impersonating, the current
  // actor deliberately has the target person's role and scopes. Bearer
  // precedence stays intact — only a cookie-resolved user with real-admin
  // provenance may use the cookie session behind this request.
  if (
    path === '/api/admin/impersonate'
    && req.method === 'DELETE'
    && actor.kind === 'user'
    && actor.via
  ) {
    const sessionId = sessionIdFor(req);
    const via = actor.via;
    const ended = sessionId
      ? db.transaction(() => {
        const at = now();
        const row = db
          .query<
            { user_id: string; expires_at: string; acting_as: string | null },
            [string]
          >('SELECT user_id, expires_at, acting_as FROM sessions WHERE id = ?')
          .get(sessionId);
        if (
          !row?.acting_as
          || row.acting_as !== actor.user.id
          || row.expires_at <= at
        ) {
          return false;
        }

        const real = getUser(db, row.user_id);
        if (
          !real
          || real.disabled_at
          || real.role !== 'admin'
          || real.id !== via.id
        ) {
          return false;
        }

        const changed = db
          .query(
            `UPDATE sessions SET acting_as = NULL
               WHERE id = ? AND user_id = ? AND acting_as = ? AND expires_at > ?`,
          )
          .run(sessionId, real.id, row.acting_as, at).changes;
        if (!changed) return false;
        audit(
          db,
          { kind: 'user', user: real, scopes: [] },
          'admin.impersonate.end',
          row.acting_as,
          {},
        );
        return true;
      }).immediate()
      : false;
    if (ended) return json({ ok: true });
  }

  const impersonating =
    actor.kind === 'user' && actor.via
      ? {
          as: { id: actor.user.id, name: actor.user.name, glyph: actor.user.glyph },
          real: { id: actor.via.id, name: actor.via.name },
        }
      : null;

  if (path === '/api/session' && req.method === 'GET') {
    if (actor.kind !== 'user') return json({ user: null });
    const { id, name, glyph, role, slug } = actor.user;
    const skin = readSkin();
    return json({
      user: {
        id, name, glyph, role, slug,
        ...(studySwitched(db)
          ? (role === 'guest' ? {} : { remembrall: 'decks' as const })
          : ankiMark(db, id) === 'off' ? {} : { anki: ankiMark(db, id) }),
      },
      nav: navigation(MODULES, {
        admin: isAdmin(actor),
        family: role !== 'guest',
        scopes: actor.scopes,
      }, skin),
      season: houseSeason(db, { userId: id, family: role !== 'guest', today: new Date() }),
      ...brandedSkin(skin),
      ...(impersonating ? { impersonating } : {}),
    });
  }

  if (path === '/api/me/activity' && req.method === 'GET') {
    requireScope(actor, 'core:read');
    // 2026-09-06: an agent is served as the person its token is bound to, the
    // same as the home screen and the perch above. No `?user=` is read here at
    // all, so a bound token sees exactly one person's activity — its own — and
    // an unbound token has nobody to be and is refused.
    const userId =
      actor.kind === 'user' ? actor.user.id : agentPerson(db, actor, null);
    return json(activityForUser(db, userId));
  }

  // The signed-in person's own profile (#199). A person's cookie only: an agent has no profile of its own.
  if (path === '/api/me/profile' && req.method === 'PATCH') {
    requireScope(actor, 'core:write');
    if (actor.kind !== 'user') throw forbidden('only a person edits their own profile');
    const { user, changed } = updateOwnProfile(db, actor.user, await body<UserPatch>());
    if (Object.keys(changed).length > 0) audit(db, actor, 'profile.edit', user.id, personEditMeta(changed));
    const { name, glyph, title, birthday, blurb } = user;
    return json({ name, glyph, title, birthday, blurb });
  }

  // ── the ambient wall panel: no login, by design (ISC-12) ──
  if (path === '/api/panel' && req.method === 'GET') {
    const today = new Date();
    // Taken before anything is read: whatever this stamp covers is in the answer (#137).
    const stamp = houseStamp(db);
    // The recent saves (#134), read before the blocks: a save the wall lights is always in the data beside it.
    const saves = recentSaves(db, MODULES, today);
    // Blocks on the wall (#116): the home board leaves these out; every block's data is still sent, for the doors.
    // Read with the saves, before anything is awaited: the board lights the block that grew between two panels (#135),
    // so a save of the blocks and the set it saved must arrive on the same one.
    const hidden = hiddenBlocks(db);
    const blocks: Record<string, unknown> = {};
    for (const m of MODULES) {
      if (m.panel) blocks[m.id] = await m.panel({ db, userId: '', today, ip });
    }
    // The wall belongs to the house, not a guest surface: it wears the house season.
    const season = houseSeason(db, { userId: null, family: true, today });
    // Which wall has which stamp (#137), from the wall's own addresses only. In memory: an audit row would move the stamp.
    if (inNets(ip, process.env.BURROW_WALL_NETS)) noteWallRead(db, req.headers.get(WALL_ID_HEADER), stamp);
    return json({ today: today.toISOString(), tz: houseTimeZone(), season, ...brandedSkin(readSkin()), hidden, recentSaves: saves, blocks });
  }

  // The wall stamp (#132, #266): it moves with every save, every sync that
  // changed rows and every restart, and the wall reads the panel when it does.
  if (path === '/api/panel/stamp' && req.method === 'GET') {
    return json({ stamp: houseStamp(db) }, { headers: { 'cache-control': 'no-store' } });
  }

  if (path.startsWith('/api/panel/m/')) {
    const rest = path.slice('/api/panel/m/'.length);
    const modId = rest.split('/')[0]!;
    const mod = MODULES.find((m) => m.id === modId);
    if (!mod?.panelApi) throw notFound('no such panel module');
    let subPath = '/' + rest.slice(modId.length).replace(/^\//, '');
    let panelBody = body;
    if (isDemoMode() && modId === 'owlery' && req.method === 'POST' && subPath === '/note') {
      if (!inNets(ip, process.env.BURROW_WALL_NETS)) throw forbidden('the note is written only at the kitchen wall');
      const raw = await body<Record<string, unknown>>({ optional: true });
      const first =
        raw && typeof raw === 'object' && Array.isArray((raw as { strokes?: unknown }).strokes)
          ? ((raw as { strokes: Record<string, unknown>[] }).strokes[0] ?? raw)
          : raw;
      const validColors = ['black', 'blue', 'red', 'green', 'gold', 'erase'];
      const validWidths = [1, 2, 3];
      const stroke =
        first &&
        typeof first === 'object' &&
        typeof first.id === 'string' &&
        Array.isArray(first.p) &&
        typeof first.c === 'string' &&
        validColors.includes(first.c) &&
        typeof first.w === 'number' &&
        validWidths.includes(first.w)
          ? { id: first.id, p: first.p, c: first.c, w: first.w }
          : {
              id:
                first && typeof first.id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(first.id)
                  ? first.id
                  : `demo_${Date.now().toString(36).slice(-6)}ab`,
              c:
                first && typeof first.c === 'string' && validColors.includes(first.c)
                  ? first.c
                  : 'black',
              w:
                first && typeof first.w === 'number' && validWidths.includes(first.w)
                  ? first.w
                  : 2,
              p:
                first && Array.isArray(first.p) && first.p.length >= 2
                  ? first.p
                  : first && Array.isArray(first.points) && first.points.length >= 2
                    ? first.points
                    : [
                        [24, 32],
                        [180, 64],
                      ],
            };
      subPath = '/note/strokes';
      panelBody = async <T>() => stroke as unknown as T;
    } else if (
      isDemoMode() &&
      modId === 'map' &&
      req.method === 'POST' &&
      (subPath === '/timers/start' || subPath === '/timers/cancel')
    ) {
      subPath = subPath === '/timers/start' ? '/timer-start' : '/timer-cancel';
      const raw = await body<Record<string, unknown>>({ optional: true });
      const normalized =
        raw && typeof raw === 'object' && 'id' in raw && 'seconds' in raw && 'name' in raw
          ? raw
          : {
              id: typeof raw?.id === 'string' ? raw.id : `timer_${Date.now().toString(36)}1234`,
              seconds:
                typeof raw?.seconds === 'number'
                  ? raw.seconds
                  : typeof raw?.duration === 'number'
                    ? raw.duration
                    : typeof raw?.minutes === 'number'
                      ? raw.minutes * 60
                      : 300,
              name: typeof raw?.name === 'string' ? raw.name : null,
            };
      panelBody = async <T>() => normalized as unknown as T;
    }
    const response = await mod.panelApi({ db, req, ip, method: req.method, subPath, body: panelBody });
    if (!response) throw notFound('no such panel route');
    return response;
  }

  if (path === '/api/home' && req.method === 'GET') {
    requireScope(actor, 'core:read');
    const userId =
      actor.kind === 'user'
        ? actor.user.id
        // ISC-532: an agent acts as the person its token is bound to. This took
        // `?user=` at face value, so any token with the core scope could read
        // any person's screen — and no signed-in person, Keeper included, can
        // read another's here, so the agent lane gets no broader reach either.
        : agentPerson(db, actor, url.searchParams.get('user'));
    const today = new Date();
    const seenAs = actor.kind === 'user' && actor.via !== undefined;
    const widgets: Record<string, unknown> = {};
    for (const m of MODULES) {
      if (m.parentsOnly && !isAdmin(actor) && !keeperByProxy(db, actor, m.id)) continue;
      if (hasScope(actor, `${m.id}:read`)) {
        widgets[m.id] = await m.widget(seenAs ? { db, userId, today, seenAs } : { db, userId, today });
      }
    }
    return json({
      nav: navigation(
        MODULES,
        actor.kind === 'user'
          ? {
              admin: isAdmin(actor),
              family: actor.user.role !== 'guest',
              scopes: actor.scopes,
            }
          : undefined,
        readSkin(),
      ),
      widgets,
      ...(impersonating ? { impersonating } : {}),
    });
  }

  // The Wall settings hub (#49): the wall settings this viewer may see, with their live status. A viewer
  // with none gets what any unknown address gets. Signed-in portal sessions and keeper tokens only; reads
  // nothing but the database and writes nothing, so it keeps no audit row.
  if (path === '/api/wall-settings' && req.method === 'GET') {
    requireScope(actor, 'core:read');
    const settings = wallSettingsFor(db, actor as Actor, MODULES);
    if (settings.length === 0) throw notFound();
    return json({ settings, hidden: hiddenBlocks(db) });
  }

  // Whether a wall has a save yet (#137), for whoever may see a wall setting. Without a stamp it is judged from
  // now, which is at or after the save the page just made; the page asks again with the stamp it was answered.
  if (path === '/api/wall-settings/seen' && req.method === 'GET') {
    requireScope(actor, 'core:read');
    if (wallSettingsFor(db, actor as Actor, MODULES).length === 0) throw notFound();
    const stamp = url.searchParams.get('stamp') ?? houseStamp(db);
    if (!isStamp(stamp)) throw badRequest('stamp is not one this house answered');
    const answer: WallSeenAnswer = { seen: wallSeen(db, stamp), stamp };
    return json(answer, { headers: { 'cache-control': 'no-store' } });
  }

  // Blocks on the wall (#116): the house's own wall setting. Parents only, never a keeper scope: a keeper,
  // a child or a keeper's agent is refused. PUT takes the whole hidden set.
  if (path === '/api/wall-settings/blocks' && (req.method === 'GET' || req.method === 'PUT')) {
    requireScope(actor, req.method === 'GET' ? 'core:read' : 'core:write');
    if (!isAdmin(actor)) throw forbidden('only a parent changes the blocks on the wall');
    if (req.method === 'PUT') {
      const b = await body<{ hidden?: unknown }>();
      const checked = checkHidden(b?.hidden);
      if ('problem' in checked) throw badRequest(checked.problem);
      setHiddenBlocks(db, checked.hidden);
      audit(db, actor, 'wall.blocks', null, { hidden: checked.hidden });
    }
    const hidden = hiddenBlocks(db);
    return json({ hidden, status: blocksStatus(hidden) });
  }

  if (path === '/api/perch' && req.method === 'GET') {
    requireScope(actor, 'core:read');
    const userId =
      actor.kind === 'user'
        ? actor.user.id
        // ISC-532: an agent acts as the person its token is bound to. This took
        // `?user=` at face value, so any token with the core scope could read
        // any person's screen — and no signed-in person, Keeper included, can
        // read another's here, so the agent lane gets no broader reach either.
        : agentPerson(db, actor, url.searchParams.get('user'));
    return json(perchFor(db, userId));
  }

  // The portal stamp (#250): the wall's own value, for a signed-in parent or child. A guest's portal asks for none,
  // and an agent has no screen to keep.
  if (path === '/api/stamp' && req.method === 'GET') {
    requireScope(actor, 'core:read');
    if (actor.kind !== 'user' || actor.user.role === 'guest') throw forbidden('the stamp is for the family');
    return json({ stamp: houseStamp(db) }, { headers: { 'cache-control': 'no-store' } });
  }

  if (path === '/api/people' && req.method === 'GET') {
    requireScope(actor, 'core:read');
    // The family roster in the viewer's words: through the one name seam, so a
    // child's roster names Dad and Mom (Phase 48). The called word and the
    // pronoun stay server-side; the roster's shape is unchanged. An archived
    // person is not on it (#201); the Desk's own list still has them.
    return json(
      namePeople(db, currentUsers(db).filter((user) => user.role !== 'guest'), actorPerson(actor))
        .map(({ secret_hash: _drop, pronoun: _pronoun, called: _called, ...rest }) => rest),
    );
  }

  // ── media: pictures and sound for cards ──
  if (path === '/api/media' && req.method === 'POST') {
    requireScope(actor, 'core:write');
    const form = await readRequestBody(req, { format: 'multipart' });
    const file = form.get('file');
    if (!(file instanceof File)) throw badRequest('no file in the upload');
    // 2026-09-06: the uploader is a PERSON — the signed-in one, or the person
    // a bound agent acts for. It recorded null for every agent, on the column
    // whose whole job is to say who put the bytes there.
    const row = await storeMedia(db, file, actorPerson(actor));
    audit(db, actor, 'media.upload', row.id, { kind: row.kind, bytes: row.bytes });
    return json(row);
  }

  if (path.startsWith('/api/media/') && req.method === 'GET') {
    requireScope(actor, 'core:read');
    const { row, bytes } = getMedia(db, path.slice('/api/media/'.length));
    // Private-media precedent, now KEPT rather than merely promised (ISC-533):
    // a global content-addressed URL inherits the strictest visibility of every
    // module reference to the shared hash. This door used to enforce the
    // School's ownership and nothing else, so an Owlery VOICE LETTER — a media
    // id like any other — was served to every actor holding `core:read`,
    // guests included, without ever touching the Owlery's routes.
    //
    // Each module answers for its own references and nothing else; `null` is a
    // module abstaining, not a module voting to allow. A hash no module claims
    // keeps exactly the behaviour it has always had.
    const verdicts = MEDIA_GATES.filter((gate) =>
      MODULES.some(({ id }) => id === gate.module),
    )
      .map((gate) => gate.may(db, actor, row.id))
      .filter((verdict): verdict is boolean => verdict !== null);
    if (verdicts.length > 0 && !verdicts.every(Boolean)) {
      throw forbidden('that recording belongs to someone else');
    }
    // Bun serves a Node Buffer as a body perfectly well. The DOM's `BodyInit`
    // does not know that, and copying a multi-megabyte audio file on every
    // request to satisfy a type would be a real cost for no real gain.
    return new Response(bytes as unknown as BodyInit, {
      headers: {
        'content-type': row.mime,
        // The id is the sha256 of these exact bytes, so this can never go stale.
        'cache-control': 'private, max-age=31536000, immutable',
        'content-disposition': `inline; filename="${row.id}.${row.ext}"`,
      },
    });
  }

  if (path === '/api/audit' && req.method === 'GET') {
    requireScope(actor, 'core:read');
    if (!isAdmin(actor)) throw forbidden('the log is for grown-ups');
    return json(recentAudit(db, Number(url.searchParams.get('limit') ?? 100)));
  }

  // ── core administration, before modules and behind one grown-up gate ──
  if (path.startsWith('/api/admin/')) {
    requireScope(actor, 'core:read');
    if (!isAdmin(actor)) throw forbidden("the keeper's desk is for grown-ups");
    return json(await handleAdmin(db, actor, req, url, body));
  }

  // ── module routes, mounted at /api/m/<id> ──
  if (path.startsWith('/api/m/')) {
    const rest = path.slice('/api/m/'.length);
    const modId = rest.split('/')[0]!;
    const mod = MODULES.find((m) => m.id === modId);
    if (!mod) throw notFound('no such module');
    // Private modules must not name their scope in a denied response. Keep
    // the route's scope/admin checks and its live handler check below as well.
    if (mod.parentsOnly && !isAdmin(actor) && !keeperByProxy(db, actor, mod.id)) {
      throw notFound('no such module');
    }
    const sub = '/' + rest.slice(modId.length).replace(/^\//, '');

    for (const route of mod.routes) {
      if (route.method !== req.method) continue;
      const params = matchPath(route.path, sub);
      if (!params) continue;
      requireScope(actor, route.scope);
      const ctx: Ctx = { db, actor: actor as Actor, req, url, ip, params, body };
      route.preflight?.(ctx);
      // The grown-up gate, with ONE named exception. `keeperByProxy` lets an
      // agent through THIS module's gate when its token carries this module's
      // hand-enumerated keeper scope AND is bound to a person who is an enabled
      // admin at this instant. Everything else about the route is unchanged —
      // its own `scope` was already required above, and its handler still owns
      // its audit row, which names the AGENT, never the Keeper.
      if (route.admin && !isAdmin(actor) && !keeperByProxy(db, actor, mod.id)) {
        throw forbidden('that one is for grown-ups');
      }
      return ((result: unknown) => result instanceof Response ? result : json(result))(await route.handler(ctx));
    }
    throw notFound('no such route');
  }

  throw notFound('no such route');
}

// ── static client ────────────────────────────────────────────────────────────

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

/**
 * Stamp `theme` into the document's `<html>` as its `data-theme`, replacing
 * the one the build wrote. A document with no `<html>` tag is left as it is.
 * `theme` is checked again here because it lands inside served markup.
 */
export function stampTheme(html: string, theme: string): string {
  const word = isThemeWord(theme) ? theme : everydayOf().theme;
  return html.replace(/<html\b[^>]*>/i, (tag) =>
    /\sdata-theme="[^"]*"/i.test(tag)
      ? tag.replace(/\sdata-theme="[^"]*"/i, ` data-theme="${word}"`)
      : tag.replace(/>$/, ` data-theme="${word}">`),
  );
}

/**
 * One file of the built client, or the SPA's index.html. `art` is the chosen
 * look's art set: a path it answers is served from the pack, every other path
 * from the build (so a pack replaces or adds files one at a time).
 */
export function staticFile(
  path: string,
  clientRoot = CLIENT_DIST,
  theme: () => string = () => everydayOf().theme,
  art: (path: string) => string | undefined = (p) => activeLook().art.get(p),
): Response {
  if (!existsSync(clientRoot)) {
    return new Response(
      'The Burrow client is not built yet.\n\n  cd ~/code/burrow && bun run build\n',
      { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } },
    );
  }
  // No traversal: resolve inside dist and refuse anything that escapes.
  const packFile = art(path);
  const wanted = packFile ?? join(clientRoot, path);
  // A DIRECTORY at the wanted path is not a file — /map collides with dist/map/ (the art
  // assets), and readFileSync on a directory is EISDIR. Directories fall through to the SPA.
  const isFile =
    !path.endsWith('/') &&
    (packFile !== undefined || wanted.startsWith(clientRoot)) &&
    existsSync(wanted) &&
    statSync(wanted).isFile();
  const target = isFile ? wanted : join(clientRoot, 'index.html');
  const ext = target.slice(target.lastIndexOf('.'));
  const rawHtml = ext === '.html' ? stampTheme(readFileSync(target, 'utf8'), theme()) : null;
  const body =
    rawHtml !== null
      ? rawHtml.replace(/<html\b[^>]*>/i, (tag) =>
          /\sdata-tz="[^"]*"/i.test(tag)
            ? tag.replace(/\sdata-tz="[^"]*"/i, ` data-tz="${houseTimeZone()}"`)
            : tag.replace(/>$/, ` data-tz="${houseTimeZone()}">`),
        )
      : readFileSync(target);
  return new Response(body, {
    headers: {
      'content-type': TYPES[ext] ?? 'application/octet-stream',
      'cache-control': isFile && !packFile && path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      // The served document is stamped for the viewer her cookie names, so no
      // cache may hand one person's first paint to another.
      ...(ext === '.html' ? { vary: 'Cookie' } : {}),
    },
  });
}

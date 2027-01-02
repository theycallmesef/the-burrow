#!/usr/bin/env bun
/**
 * tools/verify-custom.ts — Automated guardrail validator for AI customizations.
 *
 * Checks:
 *   1. data/family.json (and data/family.local.json when present) schema
 *      (non-empty houseName, dailyTitle, coinName, members array with unique
 *      usernames and valid roles/PINs, accepting admin/member and parent/child,
 *      a versesFile, when set, that is a file in data/ with a verse in it, and
 *      names, blurbs and house words within shared/limits.ts). House words set by
 *      the environment are held to the same limits.
 *      data/family.stress.json too, with every value put to the app's own rules.
 *   2. Every room in ROOMS (server/modules/map/rooms.ts) has matching geometry
 *      in MAP_PLAN (server/modules/map/plan.ts) and an SVG file at
 *      client/public/map/plan/rooms/<id>.svg.
 *   3. All CSS files under client/src/ contain zero `transition:[^;]*background`
 *      rules and zero raw hex color literals outside design/tokens.css.
 *   4. AGENTS.md references existing file paths (including
 *      client/src/screens/Home.tsx and client/src/screens/Panel.tsx) and valid
 *      SQLite table names from the repository schema.
 *   5. The skin (shared/skin.ts): every skin defines every key, and no
 *      client file writes a module or role name (GUARDED_WORDS) as a literal
 *      in a string or JSX text instead of reading it from the skin.
 *   6. Every look pack (design/looks/<id>/): manifest, skin keys, token block
 *      parity with the base theme, art that replaces a real file, safe badge
 *      and icon pictures (an icon named for its role), house words within
 *      their limits once `{surname}` is filled in, every other word within its
 *      limit and carrying its default's placeholders (shared/limits.ts). The lists in
 *      docs/ADD-A-LOOK.md (look settings, icon roles) match their typed source.
 *      Also prints, per look, the words and the art it borrows from the default
 *      look (tools/look-borrows.ts): information, never a failure.
 *   7. Census (tools/census.ts): counts of rule violations held to a baseline.
 *   8. TypeScript type-check (`bunx tsc --noEmit`).
 *
 * Flags:
 *   --media-clean           Verify no forbidden private paths exist and no file
 *                           under client/public/, data/, or docs/ carries camera
 *                           EXIF Make, Model, or GPS metadata.
 *   --check-room-id <id>    Verify a specific room ID exists in ROOMS, MAP_PLAN,
 *                           and client/public/map/plan/rooms/<id>.svg.
 *   --check-css-file <path> Check a specific CSS file for forbidden background
 *                           transitions or raw hex color literals.
 *   --family-file <path>    Validate a specific family.json path.
 *   --no-tsc                Skip `bunx tsc --noEmit` (for fast unit test probes).
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { ROOMS } from '../server/modules/map/rooms.ts';
import { MAP_PLAN } from '../server/modules/map/plan.ts';
import { joinLines } from '../server/lib/text.ts';
import {
  envHouseWordProblems,
  houseWordProblems,
  lookHouseWordProblems,
  lookWordProblems,
  normalizeFamilyRole,
  personTextProblems,
  readVerses,
  resolveFamilyConfigPath,
} from '../server/seed.ts';
import ts from 'typescript';
import { missingSkinKeys, SKIN_KEYS, SKINS } from '../shared/skin.ts';
import { findSkinLiterals, scriptKindOf, SKIN_READERS } from './skin-literals.ts';
import { DEFAULT_LOOK_ID, loadLooks, lookIssues, LOOKS_DIR } from '../server/looks.ts';
import { iconRolesGuide } from '../shared/icon-roles.ts';
import { guideBlockOf, lookSettingsGuide, TYPE_ROLES } from '../shared/look-settings.ts';
import { glyphProblem, titleProblem } from '../shared/glyph.ts';
import { runCensus } from './census.ts';
import { lookBorrowLines } from './look-borrows.ts';
import { stressFamilyProblems } from './stress-family-check.ts';

const REPO_ROOT = resolve(import.meta.dir, '..');

export interface VerifyIssue {
  check: 'family' | 'map' | 'css' | 'media' | 'agents' | 'skin' | 'looks' | 'tsc' | 'sqlite' | 'census' | 'wall-blocks';
  message: string;
}

const VALID_ROLES = new Set(['admin', 'member', 'parent', 'child', 'guest']);
const FORBIDDEN_BG_TRANSITION = /transition(?:-property)?\s*:[^;}]*\bbackground(?:-color)?\b/i;
const RAW_HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function validateSingleFamilyFile(familyPath: string, labelName: string): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  if (!existsSync(familyPath)) {
    issues.push({ check: 'family', message: `Missing family configuration file: ${familyPath}` });
    return issues;
  }

  let data: any;
  try {
    data = JSON.parse(readFileSync(familyPath, 'utf8'));
  } catch (err) {
    issues.push({ check: 'family', message: `Invalid JSON in ${familyPath}: ${(err as Error).message}` });
    return issues;
  }

  for (const field of ['houseName', 'dailyTitle', 'coinName'] as const) {
    if (typeof data?.[field] !== 'string' || data[field].trim().length === 0) {
      issues.push({ check: 'family', message: `${labelName}: "${field}" must be a non-empty string` });
    }
  }
  for (const problem of houseWordProblems(data ?? {})) issues.push({ check: 'family', message: `${labelName}: ${problem}` });

  if (!Array.isArray(data?.members) || data.members.length === 0) {
    issues.push({ check: 'family', message: `${labelName}: "members" must be a non-empty array` });
    return issues;
  }

  const seenUsernames = new Set<string>();
  data.members.forEach((member: any, idx: number) => {
    const name = typeof member?.name === 'string' ? joinLines(member.name) : '';
    const named = name ? ` (${name})` : '';
    const label = `${labelName} members[${idx}]${named}`;
    if (typeof member?.name !== 'string' || member.name.trim().length === 0) {
      issues.push({ check: 'family', message: `${label}: "name" must be a non-empty string` });
    }
    if (typeof member?.username !== 'string' || !/^[a-z0-9._-]+$/i.test(member.username.trim())) {
      issues.push({ check: 'family', message: `${label}: "username" must be a valid non-empty identifier` });
    } else {
      const normalized = member.username.trim().toLowerCase();
      if (seenUsernames.has(normalized)) {
        issues.push({ check: 'family', message: `${label}: duplicate username "${member.username}"` });
      }
      seenUsernames.add(normalized);
    }
    if (typeof member?.role !== 'string' || !VALID_ROLES.has(member.role)) {
      issues.push({
        check: 'family',
        message: `${label}: invalid role "${String(member?.role)}" (expected admin, member, parent, child, or guest)`,
      });
    } else {
      const mapped = normalizeFamilyRole(member.role);
      if (mapped !== 'admin' && mapped !== 'member' && mapped !== 'guest') {
        issues.push({
          check: 'family',
          message: `${label}: role "${member.role}" could not be normalized`,
        });
      }
    }
    if (member?.glyph !== undefined) {
      if (typeof member.glyph !== 'string' || member.glyph.trim().length === 0) {
        issues.push({ check: 'family', message: `${label}: "glyph" must be a non-empty string (an emoji or badge:<id>)` });
      } else {
        const glyphIssue = glyphProblem(member.glyph.trim());
        if (glyphIssue) issues.push({ check: 'family', message: `${label}: ${glyphIssue}` });
      }
    }
    for (const problem of personTextProblems(member ?? {})) issues.push({ check: 'family', message: `${label}: ${problem}` });
    if (member?.title !== undefined) {
      const titleIssue = titleProblem(member.title);
      if (titleIssue) {
        issues.push({ check: 'family', message: `${label}: ${titleIssue}` });
      }
    }
    if (member?.pin !== undefined && member?.pin !== null) {
      if (typeof member.pin !== 'string' || !/^\d{4}$/.test(member.pin)) {
        issues.push({ check: 'family', message: `${label}: "pin" must be a 4-digit string when provided` });
      }
    }
  });

  if (data.versesFile !== undefined) {
    try {
      if (readVerses(data.versesFile).length === 0) throw new Error(`"versesFile" names data/${data.versesFile}, which holds no verse`);
    } catch (error) {
      issues.push({ check: 'family', message: `${labelName}: ${(error as Error).message}` });
    }
  }

  // Only a file of the right shape can be put to the app's validators.
  if (data.stress === true && issues.length === 0) {
    for (const problem of stressFamilyProblems(data)) issues.push({ check: 'family', message: `${labelName} ${problem}` });
  }

  return issues;
}

/** A household's file must never say it is the stress family: that would give its people fixed, public passwords. */
function householdIssues(path: string, label: string): VerifyIssue[] {
  const found = validateSingleFamilyFile(path, label);
  if (found.length === 0 && JSON.parse(readFileSync(path, 'utf8')).stress === true) {
    found.push({ check: 'family', message: `${label}: "stress" belongs only in data/family.stress.json` });
  }
  return found;
}

export function verifyFamilyJson(familyPath?: string, rootDir = REPO_ROOT): VerifyIssue[] {
  if (familyPath) {
    return validateSingleFamilyFile(familyPath, relative(rootDir, familyPath) || 'data/family.json');
  }
  const issues: VerifyIssue[] = [];
  issues.push(...householdIssues(join(rootDir, 'data', 'family.json'), 'data/family.json'));

  const localPath = join(rootDir, 'data', 'family.local.json');
  if (existsSync(localPath)) {
    issues.push(...householdIssues(localPath, 'data/family.local.json'));
  }

  const stressPath = join(rootDir, 'data', 'family.stress.json');
  if (existsSync(stressPath)) {
    const stressIssues = validateSingleFamilyFile(stressPath, 'data/family.stress.json');
    // Without the flag its values would go unchecked, and its fixed passwords unused.
    if (stressIssues.length === 0 && JSON.parse(readFileSync(stressPath, 'utf8')).stress !== true) {
      stressIssues.push({ check: 'family', message: 'data/family.stress.json: "stress" must be true' });
    }
    issues.push(...stressIssues);
  }
  return issues;
}

/** The family file this house reads, when it is not one of those in data/ (BURROW_FAMILY_CONFIG, or Docker's, beside the database). */
export function verifyFamilyInUse(rootDir = REPO_ROOT): VerifyIssue[] {
  const path = resolve(resolveFamilyConfigPath());
  const checked = ['family.json', 'family.local.json', 'family.stress.json'].map((name) => join(rootDir, 'data', name));
  return checked.includes(path) ? [] : householdIssues(path, path);
}

/** The house words the environment sets over the family file's, held to the same limits. */
export function verifyHouseWordEnv(): VerifyIssue[] {
  return envHouseWordProblems().map((message) => ({ check: 'family' as const, message }));
}

export function verifyMapRooms(extraRoomIds: string[] = [], rootDir = REPO_ROOT): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const planRooms = (MAP_PLAN as any)?.rooms ?? {};
  const roomIdsInList = new Set(ROOMS.map((r) => r.id));

  const targets = [
    ...ROOMS.map((r) => r.id),
    ...extraRoomIds,
  ];

  if (targets.length === 0) {
    issues.push({ check: 'map', message: 'ROOMS in server/modules/map/rooms.ts is empty' });
  }

  for (const id of targets) {
    if (!roomIdsInList.has(id)) {
      issues.push({ check: 'map', message: `Room "${id}" is not registered in ROOMS (server/modules/map/rooms.ts)` });
    }
    const geom = planRooms[id];
    if (!geom) {
      issues.push({ check: 'map', message: `Room "${id}" is missing geometry in MAP_PLAN.rooms (server/modules/map/plan.ts)` });
    } else {
      if (geom.floor !== 1 && geom.floor !== 2) {
        issues.push({ check: 'map', message: `Room "${id}" has invalid floor "${String(geom.floor)}" in MAP_PLAN` });
      }
      if (typeof geom.center?.x !== 'number' || typeof geom.center?.y !== 'number') {
        issues.push({ check: 'map', message: `Room "${id}" is missing numeric center.{x,y} in MAP_PLAN` });
      }
    }
    const svgPath = join(rootDir, 'client', 'public', 'map', 'plan', 'rooms', `${id}.svg`);
    if (!existsSync(svgPath)) {
      issues.push({
        check: 'map',
        message: `Room "${id}" is missing SVG file at client/public/map/plan/rooms/${id}.svg`,
      });
    } else {
      const content = readFileSync(svgPath, 'utf8');
      if (!content.includes('<svg')) {
        issues.push({
          check: 'map',
          message: `client/public/map/plan/rooms/${id}.svg does not contain a valid <svg> element`,
        });
      }
    }
  }

  return issues;
}

export function verifyCssFile(cssPath: string, rootDir = REPO_ROOT): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  if (!existsSync(cssPath)) {
    issues.push({ check: 'css', message: `CSS file does not exist: ${cssPath}` });
    return issues;
  }
  const rel = relative(rootDir, cssPath) || cssPath;
  const raw = readFileSync(cssPath, 'utf8');
  const stripped = stripCssComments(raw);
  const lines = stripped.split('\n');

  lines.forEach((line, idx) => {
    if (FORBIDDEN_BG_TRANSITION.test(line)) {
      issues.push({
        check: 'css',
        message: `${rel}:${idx + 1}: forbidden background transition rule (${line.trim()})`,
      });
    }
    if (!rel.endsWith('tokens.css') && RAW_HEX_COLOR.test(line)) {
      issues.push({
        check: 'css',
        message: `${rel}:${idx + 1}: raw hex color outside design/tokens.css (${line.trim()})`,
      });
    }
  });

  return issues;
}

export function verifyClientCss(extraCssFiles: string[] = [], rootDir = REPO_ROOT): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const clientSrc = join(rootDir, 'client', 'src');
  const cssFiles = walkFiles(clientSrc).filter((f) => f.endsWith('.css'));
  for (const file of [...cssFiles, ...extraCssFiles]) {
    issues.push(...verifyCssFile(resolve(file), rootDir));
  }
  return issues;
}

/** The wall's large boxes are blocks; their old card names must not come back (#48). Built in pieces so this file does not match itself. */
const OLD_WALL_CARD_NAMES = new RegExp(['wall-card\\b', 'data-wall-card', 'WALL_' + 'CARDS'].join('|'));

export function verifyWallBlockNames(rootDir = REPO_ROOT): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const files = ['client/src', 'test', 'tools'].flatMap((dir) => walkFiles(join(rootDir, dir)))
    .filter((f) => /\.(tsx?|css|html)$/.test(f) && !f.endsWith('verify-custom.ts'));
  for (const file of files) {
    readFileSync(file, 'utf8').split('\n').forEach((line, idx) => {
      if (OLD_WALL_CARD_NAMES.test(line)) {
        issues.push({ check: 'wall-blocks', message: `${relative(rootDir, file)}:${idx + 1}: the wall's large boxes are blocks, not cards (${line.trim().slice(0, 80)})` });
      }
    });
  }
  return issues;
}

export const FORBIDDEN_PRIVATE_PATHS = [
  'export',
  'data/esv.json',
  'data/narration',
  'data/anki-export-2024-04-27.md',
  'data/remembrall',
  'sidecar',
  'briefs',
  'server/arcade.ts',
  'deploy',
] as const;

const MEDIA_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.heic',
  '.tif',
  '.tiff',
  '.mp4',
  '.mov',
  '.m4v',
]);

/**
 * Inspects binary media files for camera EXIF APP1 headers (`Exif\0\0` with
 * Make/Model/GPS tags) or QuickTime location/camera atoms.
 */
function mediaHasCameraExifOrGps(filePath: string): string | null {
  const ext = extname(filePath).toLowerCase();
  if (!MEDIA_EXTENSIONS.has(ext)) return null;

  const buf = readFileSync(filePath);
  const latin1 = buf.toString('latin1');

  // Check for standard EXIF APP1 block or XMP camera/GPS metadata markers
  const markers = [
    'GPSInfo',
    'GPSLatitude',
    'GPSLongitude',
    'GPSAltitude',
    'com.apple.quicktime.location.ISO6709',
    'com.apple.quicktime.make',
    'com.apple.quicktime.model',
    'exif:Make',
    'exif:Model',
    'tiff:Make',
    'tiff:Model',
  ];
  for (const marker of markers) {
    if (latin1.includes(marker)) {
      return `contains metadata marker "${marker}"`;
    }
  }

  // JPEG / WebP / PNG EXIF block check (`Exif\0\0` followed by TIFF header)
  const exifIdx = latin1.indexOf('Exif\0\0');
  if (exifIdx !== -1) {
    // Check if the TIFF IFD carries Make (0x010F), Model (0x0110), or GPS IFD pointer (0x8825)
    const slice = buf.subarray(exifIdx + 6, Math.min(buf.length, exifIdx + 4096));
    if (slice.length >= 8) {
      const littleEndian = slice[0] === 0x49 && slice[1] === 0x49;
      const readU16 = (offset: number) =>
        littleEndian ? slice[offset]! | (slice[offset + 1]! << 8) : (slice[offset]! << 8) | slice[offset + 1]!;
      const ifdOffset = littleEndian
        ? slice[4]! | (slice[5]! << 8) | (slice[6]! << 16) | (slice[7]! << 24)
        : (slice[4]! << 24) | (slice[5]! << 16) | (slice[6]! << 8) | slice[7]!;
      if (ifdOffset >= 8 && ifdOffset + 2 <= slice.length) {
        const count = readU16(ifdOffset);
        for (let i = 0; i < count && ifdOffset + 2 + (i + 1) * 12 <= slice.length; i++) {
          const tag = readU16(ifdOffset + 2 + i * 12);
          if (tag === 0x010f) return 'contains EXIF Make tag (0x010F)';
          if (tag === 0x0110) return 'contains EXIF Model tag (0x0110)';
          if (tag === 0x8825) return 'contains EXIF GPSInfo IFD tag (0x8825)';
        }
      }
    }
  }

  return null;
}

export function verifyMediaClean(rootDir = REPO_ROOT): VerifyIssue[] {
  const issues: VerifyIssue[] = [];

  for (const rel of FORBIDDEN_PRIVATE_PATHS) {
    const full = join(rootDir, rel);
    if (existsSync(full) && statSync(full)) {
      issues.push({
        check: 'media',
        message: `Forbidden path exists in repository: ${rel}`,
      });
    }
  }

  const dirsToScan = [
    join(rootDir, 'client', 'public'),
    join(rootDir, 'data'),
    join(rootDir, 'docs'),
  ];
  for (const dir of dirsToScan) {
    for (const file of walkFiles(dir)) {
      const finding = mediaHasCameraExifOrGps(file);
      if (finding) {
        issues.push({
          check: 'media',
          message: `${relative(rootDir, file)}: ${finding}`,
        });
      }
    }
  }

  return issues;
}

/** `hasTable` in server/db.ts is the one "does this table exist" query; a private copy elsewhere is a finding. */
const TABLE_EXISTS_QUERY = /sqlite_master[^;`]*(?:type\s*=\s*['"]table['"]\s+AND\s+name\s*=|name\s*=[^;`]*\s+AND\s+type\s*=\s*['"]table['"])/i;

export function verifyTableExistsQueries(rootDir = REPO_ROOT): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const dbFile = join(rootDir, 'server', 'db.ts');
  for (const dir of ['server', 'tools']) {
    for (const file of walkFiles(join(rootDir, dir))) {
      if (!file.endsWith('.ts') || file === dbFile) continue;
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      if (TABLE_EXISTS_QUERY.test(code)) {
        issues.push({ check: 'sqlite', message: `${relative(rootDir, file)}: table-exists query on sqlite_master; use hasTable from server/db.ts` });
      }
    }
  }
  return issues;
}

const NON_EXISTENT_TABLES = [
  'tasks_ledger',
  'tasks_marks',
  'music_favorites',
  'music_home_speaker',
  'owlery_wall_note',
] as const;

function extractKnownTables(rootDir = REPO_ROOT): Set<string> {
  const known = new Set<string>(['_migrations']);
  const serverDir = join(rootDir, 'server');
  const scanRoot = existsSync(serverDir) ? serverDir : join(REPO_ROOT, 'server');
  for (const file of walkFiles(scanRoot)) {
    if (!file.endsWith('.sql') && !file.endsWith('.ts')) continue;
    const sql = readFileSync(file, 'utf8');
    const regex = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-zA-Z0-9_]+)/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(sql)) !== null) {
      known.add(match[1]!.toLowerCase());
    }
  }
  return known;
}

/** GitHub-style heading anchors of a Markdown file. */
function headingSlugs(md: string): Set<string> {
  return new Set(
    Array.from(md.matchAll(/^#{1,6}\s+(.+?)\s*$/gm), (m) =>
      m[1]!.toLowerCase().replace(/[`*_]/g, '').replace(/[^\p{L}\p{N} -]/gu, '').replace(/ /g, '-'),
    ),
  );
}

/** Every relative link in the UX rules page must point at a file that exists. */
export function verifyRulesDocLinks(rulesDocPath: string, rootDir = REPO_ROOT): VerifyIssue[] {
  if (!existsSync(rulesDocPath)) {
    return [{ check: 'agents', message: `Missing UX rules page at ${relative(rootDir, rulesDocPath)}` }];
  }
  const issues: VerifyIssue[] = [];
  const text = readFileSync(rulesDocPath, 'utf8');
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const [target = '', anchor] = m[1]!.split('#');
    if (/^[a-z]+:/i.test(target)) continue;
    const file = target ? join(dirname(rulesDocPath), target) : rulesDocPath;
    if (!existsSync(file)) {
      issues.push({
        check: 'agents',
        message: `UX rules page links to "${target}" which does not exist in the repository`,
      });
    } else if (anchor && file.endsWith('.md') && !headingSlugs(readFileSync(file, 'utf8')).has(anchor)) {
      issues.push({
        check: 'agents',
        message: `UX rules page links to "${target}#${anchor}" but that file has no such heading`,
      });
    }
  }
  return issues;
}

export function verifyAgentsDoc(
  rootDir = REPO_ROOT,
  agentsDocPath = join(rootDir, 'AGENTS.md'),
  promptsDocPath = join(rootDir, 'PROMPTS.md'),
  rulesDocPath = join(rootDir, 'docs/UX-RULES.md'),
): VerifyIssue[] {
  const issues: VerifyIssue[] = [];

  for (const screenRel of ['client/src/screens/Home.tsx', 'client/src/screens/Panel.tsx']) {
    if (!existsSync(join(rootDir, screenRel))) {
      issues.push({
        check: 'agents',
        message: `Missing required screen file in repository: ${screenRel}`,
      });
    }
  }

  if (!existsSync(agentsDocPath)) {
    issues.push({ check: 'agents', message: `Missing AGENTS.md at ${agentsDocPath}` });
    return issues;
  }

  const content = readFileSync(agentsDocPath, 'utf8');

  if (!content.includes('client/src/screens/Home.tsx') || !content.includes('client/src/screens/Panel.tsx')) {
    issues.push({
      check: 'agents',
      message: 'AGENTS.md must reference client/src/screens/Home.tsx and client/src/screens/Panel.tsx',
    });
  }

  if (content.includes('client/src/Home.tsx') || content.includes('client/src/Panel.tsx')) {
    issues.push({
      check: 'agents',
      message: 'AGENTS.md references non-existent client/src/Home.tsx or client/src/Panel.tsx (use client/src/screens/)',
    });
  }

  if (/\bpanelRoutes\b/.test(content) || content.includes('module.export()')) {
    issues.push({
      check: 'agents',
      message: 'AGENTS.md references non-existent BurrowModule property "panelRoutes" or "module.export()" (use "panelApi" and "exportContent")',
    });
  }

  for (const requiredProp of ['title', 'panelApi', 'exportContent'] as const) {
    if (!new RegExp(`\\b${requiredProp}\\b`).test(content)) {
      issues.push({
        check: 'agents',
        message: `AGENTS.md must document BurrowModule property "${requiredProp}"`,
      });
    }
  }

  if (existsSync(promptsDocPath)) {
    const promptsContent = readFileSync(promptsDocPath, 'utf8');
    if (/\bpanelRoutes\b/.test(promptsContent) || promptsContent.includes('module.export()')) {
      issues.push({
        check: 'agents',
        message: 'PROMPTS.md references non-existent BurrowModule property "panelRoutes" or "module.export()" (use "panelApi" and "exportContent")',
      });
    }
  }

  for (const forbiddenTable of NON_EXISTENT_TABLES) {
    if (new RegExp(`\\b${forbiddenTable}\\b`).test(content)) {
      issues.push({
        check: 'agents',
        message: `AGENTS.md references non-existent table "${forbiddenTable}"`,
      });
    }
  }

  issues.push(...verifyRulesDocLinks(rulesDocPath, rootDir));

  const knownTables = extractKnownTables();
  const codeSpans = Array.from(content.matchAll(/`([^`\n]+)`/g), (m) => m[1]!.trim());

  for (const token of codeSpans) {
    // Check explicit repo file paths (without placeholders like <id>, *, orvar/)
    if (
      /^(client|server|tools|data|docs)\/[A-Za-z0-9._/-]+\.(ts|tsx|css|json|md|sql|svg)$/.test(token) &&
      !token.endsWith('family.local.json')
    ) {
      const targetPath = join(rootDir, token);
      if (!existsSync(targetPath)) {
        issues.push({
          check: 'agents',
          message: `AGENTS.md references file path "${token}" which does not exist in the repository`,
        });
      }
    }

    // Check snake_case SQLite table identifiers
    if (
      /^(notes|cards|verse_state|review_state|reviews|users|sessions|audit_log|agent_tokens|tasks_[a-z_]+|owlery_[a-z_]+|grocery_[a-z_]+|calendar_[a-z_]+|pensieve_[a-z_]+|map_[a-z_]+|music_[a-z_]+)$/.test(
        token,
      )
    ) {
      if (!knownTables.has(token.toLowerCase())) {
        issues.push({
          check: 'agents',
          message: `AGENTS.md references SQLite table "${token}" which does not exist in schema migrations`,
        });
      }
    }
  }

  return issues;
}

/** Every skin names every key: a missing one is caught here, before a screen shows the default by accident. */
export function verifySkins(skins: Record<string, Partial<Record<string, unknown>>> = SKINS): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  for (const [name, skin] of Object.entries(skins)) {
    for (const key of missingSkinKeys(skin)) {
      issues.push({ check: 'skin', message: `Skin "${name}" is missing key "${key}" (shared/skin.ts)` });
    }
  }
  return issues;
}

/**
 * Every look pack (design/looks/<id>/): a readable manifest, skin keys that exist,
 * a complete token block of its own id, and art that replaces a real file (or is its own).
 */
/** The add-a-look guide must carry exactly the lists generated from shared/look-settings.ts and shared/icon-roles.ts. */
export function guideIssues(guide: string): string[] {
  const block = guideBlockOf(guide);
  if (block === null) return ['docs/ADD-A-LOOK.md: the list of look settings (between look-settings markers) is missing'];
  if (block !== lookSettingsGuide()) return ['docs/ADD-A-LOOK.md: the list of look settings differs from shared/look-settings.ts; paste lookSettingsGuide() between the look-settings markers'];
  if (!guide.includes(iconRolesGuide())) return ['docs/ADD-A-LOOK.md: the list of icon roles is missing or differs from shared/icon-roles.ts; paste iconRolesGuide() between the icon-roles markers'];
  return TYPE_ROLES.filter((role) => !new RegExp(`^- \`${role.name}\`: `, 'm').test(guide)).map((role) => `docs/ADD-A-LOOK.md: the type role ${role.name} is not listed under Type roles`);
}

/**
 * Ground failures the looks in the repo have today, each owned by a ticket that fixes it (the list only
 * shrinks): `verifyLooks` lets exactly these through, fails on any other, and fails on one that no longer happens.
 * It is empty: every on-ground colour in every look passes against the flat ground, the scrim fill and both peaks.
 */
export const KNOWN_GROUND_ISSUES: readonly string[] = [];

/** Every look's words held to their limits and placeholders, with the surname from `familyPath` filled in. A family file that cannot be read is the family check's to report. */
function lookWordIssues(dir: string, familyPath: string): string[] {
  const looks = [...loadLooks(dir).values()];
  try {
    return looks.flatMap((look) => [...lookHouseWordProblems(look, familyPath), ...lookWordProblems(look, familyPath)]);
  } catch {
    return [];
  }
}

export function verifyLooks(dir: string = LOOKS_DIR, known: readonly string[] = KNOWN_GROUND_ISSUES, familyPath = resolveFamilyConfigPath()): VerifyIssue[] {
  const guide = guideIssues(readFileSync(join(import.meta.dir, '..', 'docs', 'ADD-A-LOOK.md'), 'utf8'));
  const found = lookIssues(dir);
  const fixed = (dir === LOOKS_DIR ? known : []).filter((issue) => !found.includes(issue)).map((issue) => `no longer happens, remove it from KNOWN_GROUND_ISSUES: ${issue}`);
  return [...found.filter((issue) => !known.includes(issue)), ...fixed, ...guide, ...lookWordIssues(dir, familyPath)].map((message) => ({ check: 'looks' as const, message }));
}

/**
 * One information line per look other than the default: how many skin keys, and which, the look
 * leaves to the default look's word. Falling back is allowed, so this never fails; it shows a
 * look author (and the words tickets of #24) what is still left to reword.
 */
export function lookFallbackLines(dir: string = LOOKS_DIR): string[] {
  const lines: string[] = [];
  for (const [id, look] of [...loadLooks(dir)].sort(([a], [b]) => a.localeCompare(b))) {
    if (id === DEFAULT_LOOK_ID) continue;
    const fallback = missingSkinKeys(look.skin);
    lines.push(
      fallback.length === 0
        ? `look ${id}: every skin key has its own word`
        : `look ${id}: ${fallback.length} of ${SKIN_KEYS.length} skin keys use the default look's word: ${fallback.join(', ')}`,
    );
  }
  return lines;
}

/**
 * The calls in a node that run when it runs: a nested function's calls wait
 * for that function, unless `intoFunctions` asks for every call it can make.
 */
function callsNow(node: ts.Node, names: ReadonlySet<string>, { intoFunctions = false } = {}): string[] {
  const found: string[] = [];
  const visit = (n: ts.Node): void => {
    if (n !== node && !intoFunctions && ts.isFunctionLike(n)) return;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && names.has(n.expression.text)) found.push(n.expression.text);
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

/** A top-level function's body, by name: `function f() {}` or `const f = () => …`. */
function topLevelFunctions(sf: ts.SourceFile): Map<string, ts.Node> {
  const out = new Map<string, ts.Node>();
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name && st.body) out.set(st.name.text, st.body);
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) {
          out.set(d.name.text, d.initializer.body);
        }
      }
    }
  }
  return out;
}

/** The skin lookups, plus every same-file top-level function that calls one, however deep. */
function skinReadingFunctions(sf: ts.SourceFile): Set<string> {
  const readers = new Set(SKIN_READERS);
  const fns = topLevelFunctions(sf);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [name, body] of fns) {
      if (readers.has(name) || !callsNow(body, readers, { intoFunctions: true }).length) continue;
      readers.add(name);
      grew = true;
    }
  }
  return readers;
}

/**
 * Module-level constants that read the skin when the file loads (AGENTS.md §5
 * rule 7): the skin arrives with /api/session and /api/panel, after modules
 * load, so such a constant keeps the default word for good. A call to a
 * same-file function that reads the skin counts too (`const LINE = line()`).
 */
export function findLoadTimeSkinReads(filePath: string, source = readFileSync(filePath, 'utf8')): string[] {
  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKindOf(filePath));
  const readers = skinReadingFunctions(sf);
  const hits: string[] = [];
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (!d.initializer || ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)) continue;
      for (const name of new Set(callsNow(d.initializer, readers))) {
        const { line } = sf.getLineAndCharacterOfPosition(d.getStart(sf));
        hits.push(`${line + 1}: ${d.name.getText(sf)} calls ${name}() when the file loads`);
      }
    }
  }
  return hits;
}

/** No client file writes a module or role name as a literal: it reads the skin (client/src/skin.ts). */
export function verifySkinLiterals(rootDir = REPO_ROOT, files?: string[]): VerifyIssue[] {
  const targets = files ?? walkFiles(join(rootDir, 'client', 'src')).filter((f) => /\.tsx?$/.test(f) && !/\.d\.ts$/.test(f));
  const issues: VerifyIssue[] = [];
  for (const file of targets) {
    for (const hit of findSkinLiterals(file)) {
      issues.push({
        check: 'skin',
        message: `${relative(rootDir, file)}:${hit} is a literal module or role name; read it from the skin (word() in client/src/skin.ts)`,
      });
    }
    for (const hit of findLoadTimeSkinReads(file)) {
      issues.push({
        check: 'skin',
        message: `${relative(rootDir, file)}:${hit}; read the word at render time, in a function or getter (AGENTS.md §5 rule 7)`,
      });
    }
  }
  return issues;
}

export function verifyTypecheck(rootDir = REPO_ROOT): VerifyIssue[] {
  const res = Bun.spawnSync(['bunx', '--bun', 'tsc', '--noEmit'], {
    cwd: rootDir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (res.exitCode !== 0) {
    const out = (res.stdout.toString() + '\n' + res.stderr.toString()).trim();
    return [{ check: 'tsc', message: `bunx tsc --noEmit failed:\n${out}` }];
  }
  return [];
}

function parseArgs(argv: string[]) {
  const checkRoomIds: string[] = [];
  const checkCssFiles: string[] = [];
  let familyFile: string | undefined;
  let mediaClean = false;
  let noTsc = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--media-clean') {
      mediaClean = true;
    } else if (arg === '--no-tsc') {
      noTsc = true;
    } else if (arg === '--check-room-id' && argv[i + 1]) {
      checkRoomIds.push(argv[++i]!);
    } else if (arg.startsWith('--check-room-id=')) {
      checkRoomIds.push(arg.slice('--check-room-id='.length));
    } else if (arg === '--check-css-file' && argv[i + 1]) {
      checkCssFiles.push(argv[++i]!);
    } else if (arg.startsWith('--check-css-file=')) {
      checkCssFiles.push(arg.slice('--check-css-file='.length));
    } else if (arg === '--family-file' && argv[i + 1]) {
      familyFile = argv[++i]!;
    } else if (arg.startsWith('--family-file=')) {
      familyFile = arg.slice('--family-file='.length);
    }
  }

  return { checkRoomIds, checkCssFiles, familyFile, mediaClean, noTsc };
}

if (import.meta.main) {
  const opts = parseArgs(process.argv.slice(2));
  const issues: VerifyIssue[] = [];

  if (opts.mediaClean && opts.checkRoomIds.length === 0 && opts.checkCssFiles.length === 0 && !opts.familyFile) {
    issues.push(...verifyMediaClean(REPO_ROOT));
  } else {
    const familyFile = opts.familyFile ? resolve(opts.familyFile) : undefined;
    issues.push(...verifyFamilyJson(familyFile, REPO_ROOT));
    if (!familyFile) issues.push(...verifyFamilyInUse());
    issues.push(...verifyHouseWordEnv());
    issues.push(...verifyMapRooms(opts.checkRoomIds, REPO_ROOT));
    issues.push(...verifyClientCss(opts.checkCssFiles, REPO_ROOT));
    issues.push(...verifyWallBlockNames(REPO_ROOT));
    issues.push(...verifyAgentsDoc(REPO_ROOT));
    issues.push(...verifySkins());
    issues.push(...verifyLooks(undefined, undefined, familyFile));
    for (const line of [...lookFallbackLines(), ...lookBorrowLines()]) console.log(line);
    issues.push(...verifySkinLiterals(REPO_ROOT));
    issues.push(...verifyTableExistsQueries(REPO_ROOT));
    const census = runCensus(REPO_ROOT);
    for (const line of census.lines) console.log(line);
    for (const w of census.warnings) console.warn(`warning: ${w}`);
    issues.push(...census.failures.map((message) => ({ check: 'census' as const, message })));
    if (opts.mediaClean) {
      issues.push(...verifyMediaClean(REPO_ROOT));
    }
    if (!opts.noTsc && opts.checkRoomIds.length === 0 && opts.checkCssFiles.length === 0) {
      issues.push(...verifyTypecheck(REPO_ROOT));
    }
  }

  if (issues.length > 0) {
    console.error(`verify-custom FAILED (${issues.length} issue${issues.length === 1 ? '' : 's'}):`);
    for (const issue of issues) {
      console.error(`  [${issue.check}] ${issue.message}`);
    }
    process.exit(1);
  }

  console.log('verify-custom PASSED: family.json, Map rooms/SVGs, client CSS tokens, AGENTS.md, skins, look packs, and checks clean.');
}

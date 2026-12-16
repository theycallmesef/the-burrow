import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SKIN } from '../shared/skin.ts';
import { findSkinLiterals } from '../tools/skin-literals.ts';
import { DEFAULT_LOOK_ID, loadLooks } from '../server/looks.ts';
import {
  findLoadTimeSkinReads,
  lookFallbackLines,
  verifySkinLiterals,
  verifySkins,
  verifyAgentsDoc,
  verifyRulesDocLinks,
  verifyClientCss,
  verifyCssFile,
  verifyFamilyJson,
  verifyMapRooms,
  verifyLooks,
  verifyMediaClean,
  verifyTableExistsQueries,
} from '../tools/verify-custom.ts';

const ROOT = join(import.meta.dir, '..');

describe('ISC-27, ISC-48, ISC-50 verify-custom customization & documentation validator', () => {
  test('passes on the starter repository with 0 errors', () => {
    expect(verifyFamilyJson()).toEqual([]);
    expect(verifyMapRooms()).toEqual([]);
    expect(verifyClientCss()).toEqual([]);
    expect(verifyMediaClean()).toEqual([]);
    expect(verifyAgentsDoc()).toEqual([]);
  });

  test('fails when given an invalid room ID or forbidden CSS background transition', () => {
    const badRoomErrors = verifyMapRooms(['broken-room']);
    expect(badRoomErrors.length).toBeGreaterThan(0);
    expect(badRoomErrors.some((e) => e.message.includes('broken-room'))).toBe(true);

    const tmp = mkdtempSync(join(tmpdir(), 'verify-custom-test-'));
    try {
      const badCssPath = join(tmp, 'bad.css');
      writeFileSync(badCssPath, '.bad-card { transition: background-color 200ms ease; }\n');
      const badCssErrors = verifyCssFile(badCssPath);
      expect(badCssErrors.length).toBeGreaterThan(0);
      expect(badCssErrors.some((e) => e.message.includes('transition'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('verifyMediaClean fails when any forbidden private path exists', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'verify-media-clean-'));
    try {
      mkdirSync(join(tmp, 'deploy'), { recursive: true });
      writeFileSync(join(tmp, 'data-esv-placeholder'), '');
      const errors = verifyMediaClean(tmp);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.message.includes('deploy'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('verifyFamilyJson validates data/family.local.json when present and accepts parent/child roles', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'verify-family-local-'));
    try {
      mkdirSync(join(tmp, 'data'), { recursive: true });
      writeFileSync(
        join(tmp, 'data', 'family.json'),
        JSON.stringify({
          houseName: 'The Burrow',
          dailyTitle: 'The Daily Burrow',
          coinName: 'Burrow Koin',
          members: [{ name: 'Alex', username: 'alex', role: 'parent' }],
        }),
      );
      writeFileSync(
        join(tmp, 'data', 'family.local.json'),
        JSON.stringify({
          houseName: 'Local House',
          dailyTitle: 'Local Daily',
          coinName: 'Local Koin',
          members: [
            { name: 'Pat', username: 'pat', role: 'parent' },
            { name: 'Sammy', username: 'sammy', role: 'child', pin: '1234' },
          ],
        }),
      );
      expect(verifyFamilyJson(undefined, tmp)).toEqual([]);

      // Invalid role in family.local.json should fail
      writeFileSync(
        join(tmp, 'data', 'family.local.json'),
        JSON.stringify({
          houseName: 'Local House',
          dailyTitle: 'Local Daily',
          coinName: 'Local Koin',
          members: [{ name: 'Pat', username: 'pat', role: 'wizard' }],
        }),
      );
      const issues = verifyFamilyJson(undefined, tmp);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues[0]?.message).toContain('data/family.local.json');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('UX rules page: broken links are reported; manual, add-a-look guide and rules page link each other', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'verify-rules-doc-'));
    try {
      const doc = join(tmp, 'UX-RULES.md');
      writeFileSync(doc, '# Top\nSee [gone](nowhere.md) and [web](https://example.com) and [here](#top).\n');
      const issues = verifyRulesDocLinks(doc, tmp);
      expect(issues.length).toBe(1);
      expect(issues[0]?.message).toContain('nowhere.md');
      writeFileSync(join(tmp, 'T.md'), '# Top\n\n## Looks & Feel\n');
      writeFileSync(doc, '[bad](T.md#no-such) [ok](T.md#looks--feel)\n');
      expect(verifyRulesDocLinks(doc, tmp).length).toBe(1);
      expect(verifyRulesDocLinks(join(tmp, 'absent.md'), tmp).length).toBe(1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    const rules = readFileSync(join(ROOT, 'docs/UX-RULES.md'), 'utf8');
    for (const heading of ['Ground peak', 'Census']) expect(rules).toContain('## ' + heading);
    for (let n = 1; n <= 9; n++) expect(rules).toContain('\n' + n + '. **');
    expect(rules).toContain('AGENTS.md#3-');
    expect(rules).toContain('AGENTS.md#5-');
    expect(rules).toContain('ADD-A-LOOK.md');
    expect(readFileSync(join(ROOT, 'AGENTS.md'), 'utf8')).toContain('docs/UX-RULES.md');
    expect(readFileSync(join(ROOT, 'docs/ADD-A-LOOK.md'), 'utf8')).toContain('UX-RULES.md');
    expect(readFileSync(join(ROOT, '.github/pull_request_template.md'), 'utf8').match(/UX-RULES\.md/g)?.length).toBe(3);
  });

  test('verifyAgentsDoc detects non-existent table names, wrong screen paths, and wrong BurrowModule property names', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'verify-agents-doc-'));
    try {
      const badDoc = join(tmp, 'AGENTS.md');
      const badPrompts = join(tmp, 'PROMPTS.md');
      writeFileSync(
        badDoc,
        'See `client/src/Home.tsx` and `client/src/Panel.tsx` and table `tasks_ledger`, `tasks_marks`, and `music_favorites`. Uses `panelRoutes` and `module.export()`.\n',
      );
      writeFileSync(
        badPrompts,
        'Implement BurrowModule (`id`, `name`, `panelRoutes`, `export`).\n',
      );
      const issues = verifyAgentsDoc(ROOT, badDoc, badPrompts);
      expect(issues.some((i) => i.message.includes('client/src/screens/Home.tsx'))).toBe(true);
      expect(issues.some((i) => i.message.includes('tasks_ledger'))).toBe(true);
      expect(issues.some((i) => i.message.includes('tasks_marks'))).toBe(true);
      expect(issues.some((i) => i.message.includes('AGENTS.md references non-existent BurrowModule property'))).toBe(true);
      expect(issues.some((i) => i.message.includes('PROMPTS.md references non-existent BurrowModule property'))).toBe(true);
      expect(issues.some((i) => i.message.includes('BurrowModule property "title"'))).toBe(true);
      expect(issues.some((i) => i.message.includes('BurrowModule property "panelApi"'))).toBe(true);
      expect(issues.some((i) => i.message.includes('BurrowModule property "exportContent"'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('ISC-48: docs/AGENT-API.md, GLOSSARY.md, PROMPTS.md, README.md, and SECURITY.md match the 8 starter modules', () => {
    const agentApi = readFileSync(join(ROOT, 'docs/AGENT-API.md'), 'utf8');
    const glossary = readFileSync(join(ROOT, 'GLOSSARY.md'), 'utf8');
    const prompts = readFileSync(join(ROOT, 'PROMPTS.md'), 'utf8');
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const security = readFileSync(join(ROOT, 'SECURITY.md'), 'utf8');

    const excludedPattern =
      /\b(prayer|school|margins|telly|copywork|training|typing|videos|Family Videos|devotions|cycle|gringotts|christmas)\b/i;
    expect(excludedPattern.test(agentApi)).toBe(false);
    expect(excludedPattern.test(glossary)).toBe(false);

    expect(prompts).toContain('data/family.local.json');
    expect(prompts).toContain('bun run reset-family --yes');
    expect(prompts).toContain('client/src/screens/Home.tsx');

    expect(readme).toContain('data/family.local.json');
    expect(readme).toContain('server/ai.ts');
    expect(readme).toContain('ANTHROPIC_API_KEY');
    expect(readme).toContain('OPENAI_API_KEY');
    expect(readme).toContain('GEMINI_API_KEY');

    expect(security).toContain('x-forwarded-for');
    expect(security).toContain('BURROW_TRUST_PROXY=1');
    expect(security).toContain('127.0.0.1,::1');
    expect(security).toContain('0.0.0.0:7780');
  });
});

describe('verify-custom checks the look packs', () => {
  test('passes on the repository', () => {
    expect(verifyLooks()).toEqual([]);
  });

  test('fails on a pack with an unknown skin key, as a looks issue', () => {
    const dir = mkdtempSync(join(tmpdir(), 'burrow-verify-looks-'));
    try {
      for (const id of ['base', 'odd']) mkdirSync(join(dir, id));
      writeFileSync(join(dir, 'base', 'look.json'), '{"title":"The Burrow"}');
      writeFileSync(join(dir, 'odd', 'look.json'), '{"title":"Odd"}');
      writeFileSync(join(dir, 'odd', 'skin.json'), '{"theOwlry":"Comms"}');
      const issues = verifyLooks(dir);
      expect(issues).toHaveLength(1);
      expect(issues[0]!.check).toBe('looks');
      expect(issues[0]!.message).toContain('unknown skin key "theOwlry"');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('verify-custom reports the words a look leaves to the default (#100)', () => {
  test('a look missing a key gets the information line and no failure', () => {
    const dir = mkdtempSync(join(tmpdir(), 'burrow-verify-fallback-'));
    try {
      for (const id of ['base', 'odd', 'whole']) mkdirSync(join(dir, id));
      writeFileSync(join(dir, 'base', 'look.json'), '{"title":"The Burrow"}');
      writeFileSync(join(dir, 'odd', 'look.json'), '{"title":"Odd"}');
      const { theOwlery: _a, owlery: _b, ...partial } = DEFAULT_SKIN;
      writeFileSync(join(dir, 'odd', 'skin.json'), JSON.stringify(partial));
      writeFileSync(join(dir, 'whole', 'look.json'), '{"title":"Whole"}');
      writeFileSync(join(dir, 'whole', 'skin.json'), JSON.stringify(DEFAULT_SKIN));
      expect(verifyLooks(dir)).toEqual([]);
      const lines = lookFallbackLines(dir);
      expect(lines).toHaveLength(2);
      expect(lines[0]).toStartWith('look odd: 2 of ');
      expect(lines[0]).toContain("use the default look's word");
      expect(lines[0]).toContain('theOwlery');
      expect(lines[0]).toContain('owlery');
      expect(lines[1]).toBe('look whole: every skin key has its own word');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the default look gets no line; every other look in the repo gets one', () => {
    const ids = [...loadLooks().keys()].filter((id) => id !== DEFAULT_LOOK_ID).sort((a, b) => a.localeCompare(b));
    expect(lookFallbackLines().map((l) => l.slice('look '.length, l.indexOf(':')))).toEqual(ids);
  });
});

describe('verify-custom guards the skin', () => {
  test('passes on the repository: every skin is whole and no client file writes a guarded name', () => {
    expect(verifySkins()).toEqual([]);
    expect(verifySkinLiterals()).toEqual([]);
  });

  test('fails when a skin is missing a key', () => {
    const { theOwlery: _dropped, ...partial } = DEFAULT_SKIN;
    const issues = verifySkins({ default: DEFAULT_SKIN, broken: partial });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.check).toBe('skin');
    expect(issues[0]!.message).toContain('"broken"');
    expect(issues[0]!.message).toContain('"theOwlery"');
  });

  test('fails when a client file writes a module or role name as a literal again', () => {
    const dir = mkdtempSync(join(tmpdir(), 'burrow-skin-literal-'));
    try {
      const file = join(dir, 'Screen.tsx');
      writeFileSync(
        file,
        [
          "export const help = `Ask the Keeper first`;",
          "export function Screen() { return <h1>The Marauder&apos;s Map</h1>; }",
        ].join('\n'),
      );
      const issues = verifySkinLiterals(dir, [file]);
      expect(issues.map((i) => i.check)).toEqual(['skin', 'skin']);
      expect(issues[0]!.message).toContain('"Keeper"');
      expect(issues[1]!.message).toContain("\"Marauder's Map\"");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('catches a name split across JSX elements, and the module names and mid-sentence house name', () => {
    const source = [
      'export const mark = <p>The <b>Burrow</b></p>;',
      "export const lost = 'That did not reach the Burrow.';",
      "export const nav = ['Tasks', 'Groceries', 'The Calendar'];",
      'export const house = `the Map · lights`;',
    ].join('\n');
    const names = findSkinLiterals('Fixture.tsx', source).map((hit) => hit.match(/"([^"]+)"/)![1]);
    expect(names).toEqual(['Burrow', 'Burrow', 'Tasks', 'Groceries', 'Calendar', 'the Map']);
  });

  test('class names, routes, identifiers, imports and comments are not names a person reads', () => {
    const source = [
      "import { KeeperMap } from './KeeperMap.tsx';",
      '// The Owlery is drawn here.',
      "export const css = 'map-spells-strip owlery-card tasks-wall';",
      "export const path = '/api/m/pensieve/faces';",
      'export function generateIlluminatorSet() { return KeeperMap; }',
      "export const help = <p className=\"pensieve-ring\">{'not a name'}</p>;",
      "export const header = { 'X-Burrow-Wall-Session': '1' };",
      "export const title = word('spells') + Word('cast');",
    ].join('\n');
    expect(findSkinLiterals('Fixture.tsx', source)).toEqual([]);
  });

  test('fails when a module-level constant reads the skin as the file loads (AGENTS.md §5 rule 7)', () => {
    const source = [
      "import { word } from './skin.ts';",
      "export const TITLE = word('theOwlery');",
      "export function ruleLine() { return `${word('houseName')} drafted these.`; }",
      'export const RULE_LINE = ruleLine();',
      "export const LABELS = { get owl() { return word('theOwlery'); } };",
      "export const line = () => word('houseName');",
      "export function Screen() { const t = word('theOwlery'); return t; }",
      "export const HOUSE = wordBare('houseName');",
    ].join('\n');
    expect(findLoadTimeSkinReads('Fixture.ts', source)).toEqual([
      '2: TITLE calls word() when the file loads',
      '4: RULE_LINE calls ruleLine() when the file loads',
      '8: HOUSE calls wordBare() when the file loads',
    ]);
  });
});

describe('verifyTableExistsQueries: one hasTable in server/db.ts', () => {
  const plant = (files: Record<string, string>) => {
    const tmp = mkdtempSync(join(tmpdir(), 'verify-has-table-'));
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(tmp, rel, '..'), { recursive: true });
      writeFileSync(join(tmp, rel), body);
    }
    return tmp;
  };

  test('the repository is clean', () => {
    expect(verifyTableExistsQueries()).toEqual([]);
  });

  test('flags a private table-exists query in server/ and tools/, in either clause order, but not server/db.ts', () => {
    const tmp = plant({
      'server/db.ts': `db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")`,
      'server/a.ts': `db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='x'").get()`,
      'server/b.ts': `db.query("SELECT 1 FROM sqlite_master WHERE name = ? AND type = 'table'").get(n)`,
      'tools/c.ts': `db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")`,
      'server/comment.ts': `// sqlite_master is read here\nconst q = "SELECT 1 FROM t WHERE type = 'table' AND name = ?";`,
      'server/ok.ts': `db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all()`,
    });
    try {
      const files = verifyTableExistsQueries(tmp).map((i) => i.message.split(':')[0]).sort();
      expect(files).toEqual(['server/a.ts', 'server/b.ts', 'tools/c.ts']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

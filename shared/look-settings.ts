/**
 * The settings a look must supply: one typed list, grouped by kind.
 * The look loader (server/looks.ts) checks every look's token block against it,
 * and docs/ADD-A-LOOK.md must list exactly these names (verify-custom checks).
 *
 * `--ground-peak` is the brightest colour the ground's pattern paints (server/look-ground.ts proves it).
 * `onGround` marks a setting meant for text painted straight on the ground
 * (the `--on-*` scale); every other colour is for a card (AGENTS.md §5).
 *
 * The five type roles (`TYPE_ROLES`) are listed apart: only the base look must set them. Any
 * other look may leave a role unset and inherits the base look's face. Radii and art keys are
 * not listed: the base block inherits them from design/tokens.css `:root`, and a look that
 * wants its own declares them in its block without being required to.
 */
export type LookSettingKind = 'ground' | 'surface' | 'ink' | 'accent' | 'calendar' | 'shadow' | 'map';

export type LookSetting = {
  /** The CSS custom property a look's block declares. */
  readonly name: string;
  readonly kind: LookSettingKind;
  /** True when the setting is meant for text on the ground. */
  readonly onGround: boolean;
  /** True when the setting may only paint large text (3:1 is enough; otherwise text needs 4.5:1). */
  readonly largeTextOnly?: boolean;
};

export type TypeRole = {
  /** The CSS custom property holding the role's font stack. */
  readonly name: '--display' | '--body' | '--mono' | '--scripture' | '--hand';
  /** What the role is for, in the words docs/ADD-A-LOOK.md uses. */
  readonly job: string;
};

/** The five type roles. The base look sets every one; verify-custom fails when it leaves one unset. */
export const TYPE_ROLES: readonly TypeRole[] = [
  { name: '--display', job: 'headings, labels and the wordmark' },
  { name: '--body', job: 'running text and controls' },
  { name: '--mono', job: 'codes: PINs, ids, `code`, `kbd` and `samp`' },
  { name: '--scripture', job: 'Memory verses and quotes' },
  { name: '--hand', job: 'a child\'s handwriting in Owlery letters and notes' },
];

const s = (kind: LookSettingKind, onGround: boolean, ...names: string[]): LookSetting[] => names.map((name) => ({ name, kind, onGround }));

export const LOOK_SETTINGS: readonly LookSetting[] = [
  ...s('ground', false, '--bg', '--bg-2', '--ground-peak', '--backdrop', '--glow', '--glow-2'),
  ...s('ground', true, '--on-bg', '--on-bg-2', '--on-bg-3', '--on-accent', '--on-ok'),
  ...s('surface', false, '--surface', '--surface-2', '--surface-3', '--line', '--line-soft', '--disabled-bg', '--disabled-line'),
  ...s('ink', false, '--ink', '--ink-2', '--ink-3', '--disabled-ink'),
  ...s('accent', false, '--accent', '--accent-ink', '--accent-2', '--gold', '--gold-ink'),
  ...s('calendar', false, '--cal-family', '--cal-work', '--cal-today'),
  ...s('calendar', true, '--on-cal-family', '--on-cal-work', '--on-cal-today'),
  ...s('shadow', false, '--shadow', '--shadow-sm'),
  ...s('map', false, '--candle', '--candle-halo', '--wash', '--parch-stain'),
];

const GUIDE_START = '<!-- look-settings:start -->';
const GUIDE_END = '<!-- look-settings:end -->';

/** The guide's settings list, markers included, generated from the typed list: docs/ADD-A-LOOK.md carries it verbatim. */
export function lookSettingsGuide(): string {
  const groups = new Map<string, string[]>();
  for (const { name, kind, onGround } of LOOK_SETTINGS) {
    const label = onGround ? `${kind} (text on the ground)` : kind;
    groups.set(label, [...(groups.get(label) ?? []), `\`${name}\``]);
  }
  const lines = [...groups].map(([label, names]) => `- **${label}**: ${names.join(', ')}`);
  return [
    GUIDE_START,
    'The required settings, by kind (`shared/look-settings.ts` is the source; `verify-custom` fails if this list drifts from it):',
    '',
    ...lines,
    GUIDE_END,
  ].join('\n');
}

/** The marked block in a guide, or null when it has none. */
export function guideBlockOf(guide: string): string | null {
  const start = guide.indexOf(GUIDE_START);
  const end = guide.indexOf(GUIDE_END);
  return start < 0 || end < start ? null : guide.slice(start, end + GUIDE_END.length);
}

/** The names alone, in list order. */
export const LOOK_SETTING_NAMES: readonly string[] = LOOK_SETTINGS.map((setting) => setting.name);

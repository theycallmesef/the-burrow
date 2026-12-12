/**
 * The settings a look must supply: one typed list, grouped by kind.
 * The look loader (server/looks.ts) checks every look's token block against it,
 * and docs/ADD-A-LOOK.md must list exactly these names (verify-custom checks).
 *
 * `onGround` marks a setting meant for text painted straight on the ground
 * (the `--on-*` scale); every other colour is for a card (AGENTS.md §5).
 *
 * Type roles (`--display`, `--body`), radii and art keys are not listed: the
 * base block inherits them from design/tokens.css `:root`, and a look that
 * wants its own declares them in its block without being required to.
 */
export type LookSettingKind = 'ground' | 'surface' | 'ink' | 'accent' | 'calendar' | 'shadow' | 'map';

export type LookSetting = {
  /** The CSS custom property a look's block declares. */
  readonly name: string;
  readonly kind: LookSettingKind;
  /** True when the setting is meant for text on the ground. */
  readonly onGround: boolean;
};

const s = (kind: LookSettingKind, onGround: boolean, ...names: string[]): LookSetting[] => names.map((name) => ({ name, kind, onGround }));

export const LOOK_SETTINGS: readonly LookSetting[] = [
  ...s('ground', false, '--bg', '--bg-2', '--backdrop', '--glow', '--glow-2'),
  ...s('ground', true, '--on-bg', '--on-bg-2', '--on-bg-3', '--on-accent', '--on-ok'),
  ...s('surface', false, '--surface', '--surface-2', '--surface-3', '--line', '--line-soft', '--disabled-bg', '--disabled-line'),
  ...s('ink', false, '--ink', '--ink-2', '--ink-3', '--disabled-ink'),
  ...s('accent', false, '--accent', '--accent-ink', '--accent-2', '--gold', '--gold-ink'),
  ...s('calendar', false, '--cal-family', '--cal-work', '--cal-today'),
  ...s('calendar', true, '--on-cal-family', '--on-cal-work', '--on-cal-today'),
  ...s('shadow', false, '--shadow', '--shadow-sm'),
  ...s('map', false, '--candle', '--candle-halo', '--wash', '--parch-stain'),
];

/** The names alone, in list order. */
export const LOOK_SETTING_NAMES: readonly string[] = LOOK_SETTINGS.map((setting) => setting.name);

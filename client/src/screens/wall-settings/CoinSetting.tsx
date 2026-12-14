/**
 * The coin setting (#52 for #23; approved mockup design/mockups/wall-settings.html, `coinPage`):
 * the five coin pages as the tabs of one page inside the shared shell. Each tab has its own
 * address, /wall-settings/coin/<tab>; the bare /wall-settings/coin opens Asks, the first tab,
 * which wears the count of asks waiting (99+ past ninety-nine).
 */
import type { ReactElement } from 'react';
import { fillWords } from '../../../../shared/wall-settings.ts';
import { word, Word } from '../../skin.ts';
import { WALL_SETTINGS_PATH, parseWallSettingsAddress } from './paths.ts';
import type { WallSettingsSectionProps } from './sections.ts';
import { AsksSection } from './koin/AsksSection.tsx';
import { EarnersSection } from './koin/EarnersSection.tsx';
import { GiveSection } from './koin/GiveSection.tsx';
import { PaySection } from './koin/PaySection.tsx';
import { ShopSection } from './koin/ShopSection.tsx';
import { useKoinFamily } from './koin/KoinParts.tsx';

export const READY: boolean = true;

export const COIN_TABS = ['asks', 'give', 'pay', 'shop', 'earners'] as const;
export type CoinTab = (typeof COIN_TABS)[number];

/** The words on a tab, read at render (the skin arrives after this file loads). */
const TAB_WORDS: Record<CoinTab, () => string> = {
  asks: () => word('wallKoinAsks'),
  give: () => word('wallKoinGive'),
  pay: () => word('wallKoinPay'),
  shop: () => Word('theShop'),
  earners: () => fillWords(word('wallKoinEarners'), { coin: word('coin') }),
};
export const tabWords = (tab: CoinTab): string => TAB_WORDS[tab]();

export const coinTabPath = (tab: CoinTab): string => `${WALL_SETTINGS_PATH}/coin/${tab}`;

/** The tab an address opens: the one after /coin/, or Asks for the bare address. */
export function coinTabOf(path: string | undefined): CoinTab {
  const tab = parseWallSettingsAddress(path ?? '')?.tab;
  return (COIN_TABS as readonly string[]).includes(tab ?? '') ? (tab as CoinTab) : 'asks';
}

export const waitingBadge = (n: number): string => (n > 99 ? '99+' : String(n));

export function CoinTabs({ tab, waiting, go }: { tab: CoinTab; waiting: number; go: (href: string) => void }) {
  return (
    <div className="coin-tabs" role="tablist" aria-label={word('coin')} onKeyDown={(event) => {
      // Arrow keys, Home and End move between tabs, as a tablist does.
      const key = event.key, at = COIN_TABS.indexOf(tab);
      const next = key === 'ArrowRight' ? at + 1 : key === 'ArrowLeft' ? at - 1 : key === 'Home' ? 0 : key === 'End' ? COIN_TABS.length - 1 : null;
      if (next === null) return;
      event.preventDefault();
      go(coinTabPath(COIN_TABS[(next + COIN_TABS.length) % COIN_TABS.length]!));
    }}>
      {COIN_TABS.map((id) => (
        <a
          key={id}
          className="coin-tab"
          role="tab"
          id={`coin-tab-${id}`}
          aria-selected={id === tab}
          aria-controls="coin-panel"
          href={coinTabPath(id)}
          data-tab={id}
          onClick={(event) => { event.preventDefault(); go(coinTabPath(id)); }}
        >
          {tabWords(id)}
          {id === 'asks' && waiting > 0 ? <><span className="coin-count">{waitingBadge(waiting)}</span><span className="coin-sr"> {word('wallKoinTabWaiting')}</span></> : null}
        </a>
      ))}
    </div>
  );
}

const PANELS: Record<Exclude<CoinTab, 'asks'>, (props: WallSettingsSectionProps) => ReactElement> = {
  give: GiveSection, pay: PaySection, shop: ShopSection, earners: EarnersSection,
};

function Panel({ tab, ...rest }: WallSettingsSectionProps & { tab: Exclude<CoinTab, 'asks'> }) {
  const Body = PANELS[tab];
  return <Body {...rest} />;
}

export function CoinSetting({ me, go, path }: WallSettingsSectionProps) {
  const tab = coinTabOf(path);
  // One read of the parents' page serves the badge and the Asks tab, so answering an ask moves the count.
  const koin = useKoinFamily();
  return (
    <div className="card coin-surface">
      <CoinTabs tab={tab} waiting={koin.family?.asks.waiting.length ?? 0} go={go} />
      <div id="coin-panel" role="tabpanel" aria-labelledby={`coin-tab-${tab}`} className="coin-panel">
        {tab === 'asks' ? <AsksSection me={me} go={go} path={path} koin={koin} /> : <Panel tab={tab} me={me} go={go} path={path} />}
      </div>
    </div>
  );
}

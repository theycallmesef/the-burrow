/**
 * The coin's picture beside a balance or a price on the portal (#226): the kit's small coin, which a look may
 * replace. The picture is for the eye alone; the words around it say the amount and the coin's name.
 */
import type { ReactNode } from 'react';
import { word } from './skin.ts';
import { KitPicture } from './wall/kit/KitPicture.tsx';
import './coin.css';

/** The file's own size in CSS px; coin.css draws it at the size of the text. */
const PICTURE_PX = 20;

/** The coin's picture, then what it stands beside. */
export function Coin({ children }: { children: ReactNode }) {
  return (
    <span className="coin">
      <span className="coin-picture" aria-hidden="true"><KitPicture place="root" name="koin-small" on="card" size={PICTURE_PX} /></span>
      {children}
    </span>
  );
}

/** A balance or a price with its coin: "99999 Koin", or "owes 3". `nameless` where a label beside it already says the coin's name. */
export function CoinAmount({ amount, nameless = false }: { amount: number; nameless?: boolean }) {
  if (amount < 0) return <>owes <Coin>{-amount}</Coin></>;
  return <><Coin>{amount}</Coin>{nameless ? null : ` ${word('coin')}`}</>;
}

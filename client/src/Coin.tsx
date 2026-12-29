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

/** A balance with its coin: "99999 Koin", or "owes 3". `named` leaves the coin's name out where a label beside it says it. */
export function CoinBalance({ balance, named = false }: { balance: number; named?: boolean }) {
  if (balance < 0) return <>owes <Coin>{-balance}</Coin></>;
  return <><Coin>{balance}</Coin>{named ? null : ` ${word('coin')}`}</>;
}

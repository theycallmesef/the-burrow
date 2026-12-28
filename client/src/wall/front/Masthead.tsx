/**
 * The Daily Burrow's masthead (run ISA wall-kit F5, ISC-40):
 * lane F's file. The family's own title, painted in the kit (lane B's root
 * picture `masthead`, 1800 by 250), drawn 1400 wide as the approved mockup
 * shows it, so its smallest lettering stays over 20 px. It is no photograph:
 * test/wall-memories.test.tsx names this file among the wall's pictures that
 * are not memories. When the kit holds no masthead, or its file will not load,
 * the title is set in the wall's own serif instead, never an empty box. A title
 * too long for one line at that size steps down, then onto two lines, then ends
 * in an ellipsis, as the wall header's house name does (home/fit.ts, #210).
 */
import { useRef, useState } from 'react';
import { kitPicture, type KitLists } from '../kit/kit.ts';
import { MASTHEAD_STEPS, useLineFit } from '../home/fit.ts';
import { word } from '../../skin.ts';

/** The masthead's size on the page, in CSS px: the kit's 1800 by 250 at 1400 wide. */
export const MASTHEAD_PX = { width: 1400, height: 194 } as const;

export function Masthead({ kit }: { kit?: KitLists }) {
  const picture = kitPicture('root', 'masthead', 'card', kit);
  const [failed, setFailed] = useState<string | null>(null);
  if (!picture || failed === picture.src) return <TextMasthead title={word('dailyTitle')} />;
  return (
    <h1 className="wall-front-title">
      <img className="wall-front-masthead" src={picture.src} alt={word('dailyTitle')} width={MASTHEAD_PX.width} height={MASTHEAD_PX.height} draggable={false} onError={() => setFailed(picture.src)} />
    </h1>
  );
}

function TextMasthead({ title }: { title: string }) {
  const name = useRef<HTMLSpanElement>(null);
  useLineFit(name, MASTHEAD_STEPS, title);
  return <h1 className="wall-front-title"><span ref={name} className="wall-front-name">{title}</span></h1>;
}

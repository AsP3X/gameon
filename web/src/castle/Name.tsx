/* A player's name where the page shows it. Another player typed it: it can be long, in a script that runs
   the other way, or hold characters that turn what comes after them. So it stands without those in a `bdi`,
   which keeps its direction inside, and where there is no room for it, it is cut at its own end.

   What is read aloud and not shown has no element around a name: there `plain` (words.ts) is all there is. */
import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { hug, isSettled } from './fit';
import { plain } from './words';

/** All the names of the line `el` stands in: what one of them takes, another has not. */
function hugLine(el: HTMLElement): void {
  const line = el.parentElement;
  if (!line || isSettled(el)) return;
  const names = [...line.querySelectorAll<HTMLElement>(':scope > [data-hugs]')];
  line.removeAttribute('data-cut');
  for (const name of names) name.removeAttribute('style');
  // Only when all of them are measured: with the mark the line is as wide as what is in it (castle-count.css).
  line.toggleAttribute('data-cut', names.filter(hug).length > 0);
}

/** Only the browser knows what fits: it is asked again when the line has changed, or the window or its letters. */
function useFitted(box: RefObject<HTMLElement | null>, fit: ((el: HTMLElement) => void) | null): void {
  const measured = useRef('');
  useLayoutEffect(() => {
    const el = box.current,
      line = el?.parentElement;
    if (!fit || !el || !line) return;
    const now = (): string => `${line.parentElement?.clientWidth} ${line.clientWidth} ${line.textContent}`;
    if (now() === measured.current) return;
    fit(el);
    measured.current = now();
  });
  useEffect(() => {
    if (!fit) return;
    let here = true;
    const again = (): void => {
      if (here && box.current) fit(box.current);
    };
    // Now a sheet is open, and the line has the size it takes (Foot.tsx). The letters can still be on their way.
    again();
    void document.fonts?.ready.then(again);
    window.addEventListener('resize', again);
    return () => {
      here = false;
      window.removeEventListener('resize', again);
    };
  }, [box, fit]);
}

/** `hugs`: words follow in the same line, and stand right behind it also when it is cut. */
export function Name({
  children,
  className = 'ct-name',
  hugs = false,
}: {
  children: string;
  className?: string;
  hugs?: boolean;
}) {
  const box = useRef<HTMLElement>(null);
  useFitted(box, hugs ? hugLine : null);
  return (
    <bdi className={className} dir="auto" data-hugs={hugs || undefined} ref={box}>
      {plain(children)}
    </bdi>
  );
}

/** "Anne, Morgan and Flint", each of them cut by itself. `you` is a word of the page and stays whole. */
export function Names({ of, you, className }: { of: string[]; you: string; className: string }) {
  return of.map((name, i) => (
    // Two players can have one name, and the list never changes its order.
    <Fragment key={i}>
      {i > 0 && (i < of.length - 1 ? ', ' : ' and ')}
      {name === you ? (
        you
      ) : (
        <Name className={className} hugs>
          {name}
        </Name>
      )}
    </Fragment>
  ));
}

/** What the server calls a player who has no account. */
const GUEST = /^(Guest )(\d+)$/;
/** A name as it looks: without what nobody sees in it. */
const looks = (name: string): string =>
  name
    .normalize('NFKC')
    .replace(/[\p{Default_Ignorable_Code_Point}\p{C}]/gu, '')
    .trim();

/** Whether the whole of it finds room, or only its number is to be seen. */
function shorten(el: HTMLElement): void {
  el.classList.remove('ct-cut');
  el.classList.toggle('ct-cut', el.scrollWidth > el.clientWidth);
}

/**
 * A name in a tile, where nothing else says who it is. "Guest 4877" and "Guest 4805" are the same until
 * their last letters, so where that is cut, the number stands for it. It is still read aloud as a whole.
 * `among`: everybody's names. Nobody becomes what another player is called.
 */
export function TileName({ children, among, className }: { children: string; among: string[]; className: string }) {
  const box = useRef<HTMLElement>(null),
    name = plain(children),
    [, guest = '', number = ''] = GUEST.exec(name) ?? [],
    short = number !== '' && !among.some((other) => looks(other) === number);
  useFitted(box, short ? shorten : null);
  return (
    <bdi className={className} dir="auto" ref={box}>
      {short ? (
        <>
          <span className="ct-guest">{guest}</span>
          {number}
        </>
      ) : (
        name
      )}
    </bdi>
  );
}

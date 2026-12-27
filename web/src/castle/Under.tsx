/* What stands under the row in reach: on your turn the two things a key can buy, on another
   player's the last move in words. */
import type { ReactNode } from 'react';
import type { Gain, KeyUse } from '../protocol/generated/castle';
import { Avatar, seatColor } from './Avatar';
import { useLines } from './fit';
import { atItsPrice, isGain, yourself } from './moves';
import type { Move } from './moves';
import { Name } from './Name';
import { MESSENGER } from './names';
import { gainWords } from './sentences';
import { KeySign } from './signs';

/** The two uses of a key. Off is whatever the server does not offer now. */
export function Keys({ uses, onUse }: { uses: KeyUse[]; onUse: (use: KeyUse) => void }) {
  const key = (use: KeyUse, says: string) => (
    <button type="button" disabled={!uses.includes(use)} onClick={() => onUse(use)}>
      {says}
      <span className="ct-cost">
        −1 <KeySign light />
        <span className="go-sr">key</span>
      </span>
    </button>
  );
  return (
    <div className="ct-keyed">
      {key('move', `Move ${MESSENGER} `)}
      {key('cards', 'New cards ')}
    </div>
  );
}

/** Who did what, and behind it what that brought you. What the line does where it is short: fit.ts. */
export function Told({ who, did, got }: { who: ReactNode; did: string; got: Gain | undefined }) {
  return (
    <>
      <span className="ct-did">
        {who}
        {/* One text: a space of its own is not drawn in this line. */}
        {` ${did}`}
      </span>
      {got && isGain(got) && (
        <>
          {' '}
          <span className="ct-got">You got {gainWords([got])}.</span>
        </>
      )}
    </>
  );
}

/** The last move, with what was paid. `name` is that of its seat. */
export function LastMove({ move, name, yours }: { move: Move; name: string; yours: boolean }) {
  const [line] = useLines<HTMLSpanElement>();
  return (
    <p className="ct-last">
      <Avatar name={name} color={seatColor(move.seat)} size={26} />{' '}
      <span className="ct-told" ref={line}>
        <Told
          who={yours ? yourself(move.forYou) : <Name hugs>{name}</Name>}
          // A full stop only where another sentence follows.
          did={`${atItsPrice(move)}${move.got && isGain(move.got) ? '.' : ''}`}
          got={move.got}
        />
      </span>
    </p>
  );
}

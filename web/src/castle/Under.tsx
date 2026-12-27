/* What stands under the row in reach: on your turn the two things a key can buy, on another
   player's the last move in words. */
import type { KeyUse } from '../protocol/generated/castle';
import { Avatar, seatColor } from './Avatar';
import { MESSENGER } from './names';
import type { Move } from './moves';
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

/** `who` made it, in the sentence; `name` is the seat's, for its picture. */
export function LastMove({ move, name, who }: { move: Move; name: string; who: string }) {
  return (
    <p className="ct-last">
      <Avatar name={name} color={seatColor(move.seat)} size={26} />
      <span>
        {who} {move.did}
      </span>
    </p>
  );
}

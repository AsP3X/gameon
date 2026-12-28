/* Sitting down at the castle game (src/gameon/sitting.tsx). The open games of the frame (src/gameon/Games.tsx)
   do it as the game's own home does, so this is no part of the code that is loaded with the game (pages.ts). */
import { useSyncExternalStore } from 'react';
import type { Go } from '../gameon/Frame';
import { useSeats } from '../gameon/sitting';
import type { Seat, Sitting } from '../gameon/sitting';
import { AT } from '../router/addresses';
import type { CastleClient, CastleState } from './client';
import type { Intent } from './wire';

function seatOf({ seated, home, lobby, view, table }: CastleState): Seat {
  // Newer than the last `castle.home`, which may still speak of a game that ran.
  if (seated === false) return null;
  if (view && table) return view.phase === 'over' ? 'over' : table.solo ? 'solo' : 'online';
  if (lobby) return 'waiting';
  return home?.running ? (home.running.solo ? 'solo' : 'online') : null;
}

export function useSitting(castle: CastleClient, go: Go): Sitting<Intent> {
  const state = useSyncExternalStore(castle.subscribe, castle.getState),
    seat = seatOf(state),
    own = seat === 'waiting' ? state.lobby?.code : seat === 'online' ? state.table?.code : null;
  return useSeats<Intent>(
    {
      seat,
      known: state.link === 'online' && state.seated !== null,
      leave: () => castle.send({ t: 'castle.leave' }),
      take: async (intent) => {
        const r = await castle.send(intent);
        // Whoever opens a table or sits down at one is ready to play, as at Ocho.
        if (r.ok && intent.t !== 'castle.solo') void castle.send({ t: 'castle.ready', ready: true });
        return r;
      },
      isOwn: (intent) => intent.t === 'castle.join' && intent.code === own,
      table: AT.castleTable,
      cost: 'Give it up and a bot plays on for you, and you get no result.',
    },
    go,
  );
}

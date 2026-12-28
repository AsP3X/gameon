/* Sitting down at Ocho (src/gameon/sitting.tsx): what a seat is there, and how one is asked for and left. */
import { useSyncExternalStore } from 'react';
import type { Go } from '../gameon/Frame';
import { useSeats } from '../gameon/sitting';
import type { Seat, Sitting } from '../gameon/sitting';
import { AT } from '../router/addresses';
import type { OchoClient, OchoState } from './client';
import type { BotLevel, Match } from './wire';

/** What can be asked for at Ocho's home: a game alone, a table of one's own, or a seat at another's. */
export type Wish =
  | { way: 'solo'; bots: number; level: BotLevel; match: Match }
  | { way: 'open'; players: number; teams: boolean; match: Match; open: boolean }
  | { way: 'code'; code: string }
  | { way: 'table'; lobby: string };

/** One person and otherwise bots. */
export const isAlone = ({ lobby }: OchoState): boolean =>
  lobby != null && lobby.members.filter((member) => !member.bot).length === 1;

function seatOf(state: OchoState): Seat {
  const { seated, lobby, view } = state;
  if (!seated || !lobby) return null;
  if (view?.phase === 'over') return 'over';
  if (!lobby.started) return 'waiting';
  return isAlone(state) ? 'solo' : 'online';
}

export function useSitting(ocho: OchoClient, go: Go): Sitting<Wish> {
  const state = useSyncExternalStore(ocho.subscribe, ocho.getState);
  return useSeats<Wish>(
    {
      seat: seatOf(state),
      known: state.link === 'online' && state.seated !== null,
      leave: async () => {
        const r = await ocho.send({ t: 'ocho.leave' });
        if (r.ok) ocho.forget();
        return r;
      },
      take: async (wish) => {
        const { way } = wish;
        const r = await ocho.send(
          way === 'solo'
            ? { t: 'ocho.create', players: wish.bots + 1, teams: false, match: wish.match, bots: wish.level }
            : way === 'open'
              ? { t: 'ocho.create', players: wish.players, teams: wish.teams, match: wish.match, open: wish.open }
              : way === 'code'
                ? { t: 'ocho.join', code: wish.code }
                : { t: 'ocho.joinOpen', lobby: wish.lobby },
        );
        if (!r.ok) return r;
        // Whoever sits down is ready to play, and a table of bots has nobody else to wait for. Should the
        // server refuse either, the seat is there all the same: its waiting room has both buttons.
        const ready = await ocho.send({ t: 'ocho.ready', ready: true });
        if (way === 'solo' && ready.ok) await ocho.send({ t: 'ocho.start' });
        return r;
      },
      isOwn: (wish) => wish.way === 'code' && wish.code === state.lobby?.code,
      table: AT.ochoTable,
      cost: 'Give it up and you can’t come back to that match.',
    },
    go,
  );
}

/* GameOn: the frame around the game. The landing, Games, and signing up and in are its pages
   (plan item W1), and so are the profile, another player and the ladder (W5), and the four pages
   the footer leads to: how to play, privacy, the imprint and a game to suggest. Skull King is the
   one game inside it. React draws them next to the legacy renderer's #app and the online screens,
   and the page's address says which is up.

   The frame needs no connection. It asks the server who this browser is over REST and shows what
   it is told: a visitor without a session stays one on the landing, on the two forms, on the
   ladder and on another player's page, and gets a guest at Games, where they are on their way to
   a table. Nothing here decides anything about a
   game, a rating or a seat. */
import { useEffect, useRef, useState } from 'react';
import { CastleClient } from '../castle/client';
import { castleCode, usePages } from '../castle/code';
import type { GameCode } from '../castle/code';
import { Notice, Shapes, UNREACHED } from '../castle/Loading';
import { castleTransport } from '../castle/transport';
import type { Online, OnlineState } from '../net/online';
import { OchoClient } from '../ocho/client';
import { ochoTransport } from '../ocho/transport';
import { OchoPage, OchoRules } from '../ocho/Ocho';
import { reloadPage } from '../online/reload';
import type { LobbyId } from '../protocol/generated';
import { AT, isCastle } from '../router/addresses';
import type { FrameRoute } from '../router/addresses';
import { SignIn, SignUp } from './Account';
import { accountOf, GoContext } from './Frame';
import type { Go } from './Frame';
import { Games } from './Games';
import { LadderPage } from './Ladder';
import { Landing } from './Landing';
import { HowToPlayPage, ImprintPage, PrivacyPage } from './Pages';
import { PlayerPage, ProfilePage } from './Profile';
import { SuggestPage } from './Suggest';
import { useWho } from './who';

export interface GameOnProps {
  online: Online;
  state: OnlineState;
  /** The page the address names. */
  route: FrameRoute;
  go: Go;
  /** The Back of a page that has one parent, and of a page that has none (src/router/router.ts). */
  up: (parent: string) => void;
  back: (fallback: string) => void;
  /** Sit down at a public table. The online screens take it from there. */
  onJoin: (id: LobbyId) => void;
  /** Ocho's connection, kept by the page so a table outlasts a visit to another page. A frame
      without one makes its own when it first needs it. */
  ocho?: OchoClient;
  /** The castle game's, likewise. */
  castle?: CastleClient;
  /** The castle game's code, which is loaded when it is needed. */
  code?: GameCode;
  /** One of the renderer's sheets is open over the page: what is behind it takes no input. */
  behind?: boolean;
}

/** How long the page waits before it asks again for what the server has switched on. */
const CONFIG_RETRY_MS = 5000;

export function GameOn({
  online,
  state,
  route,
  go,
  up,
  back,
  onJoin,
  ocho: given,
  castle: givenCastle,
  code = castleCode,
  behind = false,
}: GameOnProps) {
  /**
   * What the player asked for on the way to a game's page, for the one visit that follows: a code
   * typed on the landing, or, without a code, a table of their own to open.
   */
  const [invite, setInvite] = useState<{ game: 'ocho' | 'castle'; code: string } | null>(null);
  useEffect(() => {
    setInvite((was) => (was?.game === route.page ? was : null));
  }, [route.page]);
  const [own] = useState(() => given ?? new OchoClient(ochoTransport));
  const ocho = given ?? own;
  const [ownCastle] = useState(() => givenCastle ?? new CastleClient(castleTransport));
  const castle = givenCastle ?? ownCastle;
  // The castle game is there only when the server says so. Null until it has said anything.
  const { config } = state,
    castleOn = config && config.castle === true,
    atCastle = isCastle(route);
  // At Games and at a game's table the player is on their way in: a browser without a session gets
  // its guest there. The games' own servers read that session and make none of their own.
  const who = useWho(
    online,
    state.me,
    route.page === 'games' ||
      route.page === 'ocho' ||
      route.page === 'ochoTeams' ||
      (castleOn === true && (route.page === 'castle' || route.page === 'castleTable')),
  );
  const season = state.config ? state.config.season : undefined;
  const account = accountOf(who) != null;

  // Switched off, the castle game's addresses are nobody's.
  useEffect(() => {
    if (atCastle && castleOn === false) go(AT.home, { replace: true });
  }, [atCastle, castleOn, go]);
  const [configFailed, setConfigFailed] = useState(false);
  // A page that cannot know yet whether it is there asks again by itself.
  useEffect(() => {
    if (!atCastle || castleOn !== null) return;
    const timer = setInterval(() => {
      setConfigFailed(true);
      void online.identify(false);
    }, CONFIG_RETRY_MS);
    return () => clearInterval(timer);
  }, [online, atCastle, castleOn]);
  // An outline is for a moment. When the server did not answer, or only this answer is missing by the
  // time it is asked for again, the page says so, and goes on asking.
  const missing = atCastle && castleOn === null,
    unanswered = missing && who.is === 'unknown';
  useEffect(() => {
    if (unanswered) setConfigFailed(true);
  }, [unanswered]);

  // Its code is asked for when one of its pages is, and not before the server says there is such a game.
  const { pages, failed: codeFailed } = usePages(code, atCastle && castleOn === true);
  /** Whether the page says that it did not come. */
  const without = useRef(false);
  useEffect(() => {
    without.current = atCastle && !pages && codeFailed;
  }, [atCastle, pages, codeFailed]);
  /**
   * The player asks again for code that did not come. When the server answers and the file still does
   * not come, it is gone: the site was updated since this page was loaded, and only a new page knows
   * the new files. A new page is also the only one that asks anew for a file that hangs, since a browser
   * hands its first request back. The page never reloads by itself, so it cannot go round in a circle,
   * and not when the game or another page is up by then.
   */
  const againCode = async (): Promise<void> => {
    const hung = code.hangs(),
      here = code.load();
    if (!hung && (await here)) return;
    if ((await online.identify(false)) !== 'failed' && !code.getPages() && without.current) reloadPage();
  };
  /** The player is on the way to the castle game: its code comes ahead of them. */
  const nearCastle = (): void => void code.load();

  // Whoever has an account has nothing to sign up for.
  useEffect(() => {
    if (account && route.page === 'signUp') go(AT.games, { replace: true });
  }, [account, route.page, go]);

  // The form gives way to Games: Back from there does not return to a form that is done.
  const entered = (): void => go(AT.games, { replace: true });
  // A page the footer led to goes back to where it was reached from, and to the front page when
  // it was reached by its address.
  const toFooter = (): void => back(AT.landing);
  return (
    <GoContext value={go}>
      <div id="gameon" inert={behind}>
        {route.page === 'ocho' || route.page === 'ochoTeams' ? (
          <OchoPage
            invite={invite?.game === 'ocho' ? invite.code : ''}
            key={route.page}
            ocho={ocho}
            who={who}
            teams={route.page === 'ochoTeams'}
            go={go}
          />
        ) : route.page === 'ochoRules' ? (
          <OchoRules />
        ) : isCastle(route) ? (
          castleOn && pages ? (
            <pages.CastlePage
              castle={castle}
              who={who}
              page={route.page}
              go={go}
              up={up}
              back={back}
              invite={invite?.game === 'castle' ? invite.code : null}
              onAgain={() => void online.identify(true)}
            />
          ) : castleOn && codeFailed ? (
            <Notice {...UNREACHED} onAct={() => void againCode()} />
          ) : missing && configFailed ? (
            // It names no game: there may be none here.
            <Notice
              known={false}
              title="This page can’t be reached right now."
              text="It keeps trying."
              action="Try again"
              onAct={() => void online.identify(false)}
            />
          ) : (
            <Shapes page={route.page} known={castleOn === true} />
          )
        ) : route.page === 'games' ? (
          <Games
            online={online}
            ocho={ocho}
            castle={castle}
            code={code}
            who={who}
            seated={state.lobby != null}
            season={season}
            config={config}
            onJoin={onJoin}
            onOpenCastle={() => {
              setInvite({ game: 'castle', code: '' });
              go(AT.castle);
            }}
          />
        ) : route.page === 'signUp' ? (
          <SignUp
            who={who}
            onSubmit={async (credentials) => {
              const r = await online.signUp(credentials);
              if (r.ok) entered();
              return r;
            }}
          />
        ) : route.page === 'signIn' ? (
          <SignIn
            who={who}
            season={season}
            onSubmit={async (credentials) => {
              const r = await online.login(credentials);
              if (r.ok) entered();
              return r;
            }}
          />
        ) : route.page === 'profile' ? (
          <ProfilePage online={online} who={who} season={season} go={go} />
        ) : route.page === 'player' ? (
          // Reached from a table, the ladder or its address: Back leads to where it was come from.
          <PlayerPage key={route.id} online={online} who={who} id={route.id} go={go} onBack={() => back(AT.ladder)} />
        ) : route.page === 'ladder' ? (
          // The ladder belongs to Skull King's ranked page, and goes back there.
          <LadderPage online={online} who={who} season={season} onBack={() => up(AT.ranked)} />
        ) : route.page === 'howToPlay' ? (
          <HowToPlayPage who={who} onBack={toFooter} />
        ) : route.page === 'privacy' ? (
          <PrivacyPage who={who} onBack={toFooter} />
        ) : route.page === 'imprint' ? (
          <ImprintPage who={who} onBack={toFooter} />
        ) : route.page === 'suggest' ? (
          <SuggestPage who={who} onBack={toFooter} />
        ) : (
          <Landing
            onInvite={(game, code) => {
              setInvite({ game, code });
              go(game === 'castle' ? AT.castle : AT.ocho);
            }}
            online={online}
            who={who}
            season={season}
            config={config}
            onNearCastle={nearCastle}
          />
        )}
      </div>
    </GoContext>
  );
}

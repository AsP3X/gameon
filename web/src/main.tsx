import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Fonts are bundled, not fetched from a CDN: the weights the legacy page asked Google Fonts for.
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import '@fontsource/pirata-one/400.css';
import './styles/tokens.css';
import './styles/tavern.css';
import './styles/online.css';
import './styles/gameon.css';
import './styles/skullking.css';
import './styles/ocho.css';
// The castle game's other styles are loaded with the game: src/castle/pages.ts.
import './styles/castle-loading.css';
import './styles/responsive.css';
import './styles/flows.css';
import './styles/desktop.css';
import './styles/dealer.css';
import './styles/bidding.css';
import './styles/counting.css';
import './styles/quickSetup.css';
import './styles/display.css';
// After every sheet above: it draws the games' homes over what those say of the cards in them.
import './styles/game-home.css';
import { Spectator } from './Spectator';
import { DisplayDialog } from './tableview/DisplayDialog';
import { App } from './App';
import { registerWorker } from './pwa';
import { loadMusic } from './sound/music';
import { loadDealerSounds, loadSamples } from './sound/samples';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');
const display = location.hash.startsWith('#display/');
// Navigating between two fragment links in the same TV tab keeps the previous document alive.
window.addEventListener('hashchange', () => {
  if (display || location.hash.startsWith('#display/')) location.reload();
});
createRoot(root).render(
  <StrictMode>
    {display ? (
      <Spectator viewer={location.hash.slice(9)} />
    ) : (
      <>
        <App />
        <DisplayDialog />
      </>
    )}
  </StrictMode>,
);
// The recorded card sounds. Nothing waits for them: the table plays the synthesised ones until they are in.
if (!display) {
  void loadSamples();
  void loadDealerSounds();
  // Installable, and able to open with no network: see src/sw.ts.
  registerWorker();
  // The menu music. The home screen is up before it is in, and stays quiet if it never arrives.
  void loadMusic();
}

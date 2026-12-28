/* The castle game as it is loaded when somebody opens it (code.ts): its stylesheets, in the order they
   count in, and its pages. The build makes one script and one stylesheet of all that only this file
   needs, and names them after it. */
import '../styles/castle.css';
import '../styles/castle-home.css';
import '../styles/castle-table.css';
import '../styles/castle-count.css';
import '../styles/castle-win.css';
import '../styles/castle-rules.css';

export { CastlePage } from './CastlePage';

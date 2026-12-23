/* The sheet: the one dialog of the table renderer. A scrim over the page and a panel that rises
   from the bottom edge of a phone and sits in the middle of a wider window (tavern.css, "sheets";
   responsive.css, "sheets are dialogs"). Round results, the scoreboard, the rules, the sound
   settings, the questions before leaving or discarding, and the table options of a scoresheet are
   all this one element with a different body.

   What the markup does not say is the renderer's: a sheet that opens takes the keyboard, what is
   behind it takes no input, and closing it hands the keyboard back to what opened it (render.ts,
   keepFocus). It slides away before the action that closes it runs, and Escape closes it
   (events.ts). */

/** What a sheet is made of. Every string is markup: escape remote text before it gets here. */
export interface SheetParts {
  /**
   * What a screen reader calls the dialog: its name in words, or the ids of the heading and of the
   * paragraph in `body` that name and describe it.
   */
  name: string | { title: string; info?: string };
  /** What the sheet holds, top to bottom: the panel lays its children out in one column. */
  body: string;
  /** The colour of a verdict: a round that went well, so-so or badly. */
  tone?: 'good' | 'mid' | 'bad';
  /** A further class on the column, for a body with a layout of its own. */
  inner?: string;
  /** Said to a screen reader in so many words: nothing behind the sheet can be reached. */
  modal?: boolean;
  /**
   * What a tap on the scrim does: the action it stands for. Closing the sheet, unless told
   * otherwise; `null` for a sheet that only its own button closes.
   */
  dismiss?: string | null;
  /**
   * The sheet was already open and is drawn again because something on it changed: it is simply
   * there, and does not rise a second time.
   */
  settled?: boolean;
}

export function sheet({ name, body, tone, inner, modal, dismiss = 'closeSheet', settled }: SheetParts): string {
  const named =
    typeof name === 'string'
      ? ` aria-label="${name}"`
      : ` aria-labelledby="${name.title}"${name.info ? ` aria-describedby="${name.info}"` : ''}`;
  const still = settled ? ' settled' : '';
  return `<div class="sheet-scrim${still}"${dismiss == null ? '' : ` data-act="${dismiss}"`}></div><div class="sheet${tone ? ' ' + tone : ''}${still}" role="dialog"${modal ? ' aria-modal="true"' : ''}${named}><div class="in${inner ? ' ' + inner : ''}">
    ${body}
  </div></div>`;
}

/**
 * The actions at the foot of a sheet whose body may be taller than the window: the body scrolls
 * inside the sheet and these stay in reach at its bottom edge.
 */
export const sheetFoot = (actions: string): string => `<div class="sheet-foot">${actions}</div>`;

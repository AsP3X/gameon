/* Castle Combo's frames: every sample `castle-server` can send reads as itself, and what the page
   doesn't know is ignored (docs/castle-protocol.md). */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import type { ClientFrame } from '../protocol/generated/castle';
import { parseFrame } from './wire';

const dir = fileURLToPath(new URL('../../../fixtures/protocol/castle/', import.meta.url));
const files = readdirSync(dir)
  .filter((file) => file.endsWith('.json'))
  .sort();
const read = (file: string): string => readFileSync(`${dir}${file}`, 'utf8');

/** The samples the server sends: every `view-*.json`, and these. */
const SERVED = [
  'ok.json',
  'err.json',
  'castle.home.json',
  'castle.home-new.json',
  'castle.lobby.json',
  'castle.lobby-gone.json',
  'castle.tables-list.json',
  'castle.superseded.json',
];
const fromServer = (file: string): boolean => file.startsWith('view-') || SERVED.includes(file);

/** The frames of the page, all of them (the type says so). Each has one sample, named by its `t`. */
const SENT = {
  hello: true,
  'castle.solo': true,
  'castle.open': true,
  'castle.join': true,
  'castle.tables': true,
  'castle.joinOpen': true,
  'castle.leave': true,
  'castle.ready': true,
  'castle.start': true,
  'castle.addBot': true,
  'castle.removeBot': true,
  'castle.bots': true,
  'castle.again': true,
  'castle.back': true,
  'castle.key': true,
  'castle.take': true,
  'castle.choose': true,
  'castle.stow': true,
  'castle.extra': true,
  'castle.unlock': true,
  'castle.endTurn': true,
} satisfies Record<ClientFrame['t'], true>;

describe("Castle Combo's wire", () => {
  it('reads every sample the server can send as it is written', () => {
    const served = files.filter(fromServer);
    expect(served.length).toBeGreaterThan(8);
    for (const file of served) expect(parseFrame(read(file)), file).toEqual(JSON.parse(read(file)));
  });

  it('has every sample on one side or the other, and a sample of each frame the page sends', () => {
    // A new sample of the server's is in neither list, whatever it is called: it fails here until it
    // is written into `SERVED`, and is then read above.
    expect(files.filter((file) => !fromServer(file))).toEqual(
      Object.keys(SENT)
        .map((t) => `${t}.json`)
        .sort(),
    );
    for (const t of Object.keys(SENT)) expect(JSON.parse(read(`${t}.json`))).toMatchObject({ t });
    for (const file of SERVED) expect(files).toContain(file);
  });

  it('ignores a frame it does not know, and what is not a frame', () => {
    for (const data of [
      'not json',
      '',
      '5',
      'null',
      '[]',
      '{}',
      '{"t":7}',
      '{"t":"castle.news"}',
      '{"t":"ocho.view"}',
      '{"t":"toString"}',
      '{"t":"ok"}',
      '{"t":"err","re":"1"}',
    ])
      expect(parseFrame(data), data).toBeNull();
    expect(parseFrame(new ArrayBuffer(4))).toBeNull();
    expect(parseFrame(undefined)).toBeNull();
  });
});

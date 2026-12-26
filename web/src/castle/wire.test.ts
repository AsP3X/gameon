/* Castle Combo's frames: every sample `castle-server` can send reads as itself, and what the page
   doesn't know is ignored (docs/castle-protocol.md). */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { parseFrame } from './wire';

const dir = fileURLToPath(new URL('../../../fixtures/protocol/castle/', import.meta.url));
const files = readdirSync(dir).filter((file) => file.endsWith('.json'));
const read = (file: string): string => readFileSync(`${dir}${file}`, 'utf8');

const fromServer = (file: string): boolean =>
  file.startsWith('view-') ||
  [
    'ok.json',
    'err.json',
    'castle.home.json',
    'castle.home-new.json',
    'castle.lobby.json',
    'castle.lobby-gone.json',
    'castle.tables-list.json',
    'castle.superseded.json',
  ].includes(file);

describe("Castle Combo's wire", () => {
  it('reads every sample the server can send as it is written', () => {
    const served = files.filter(fromServer);
    expect(served.length).toBeGreaterThan(8);
    for (const file of served) expect(parseFrame(read(file)), file).toEqual(JSON.parse(read(file)));
  });

  it('has a sample on one side or the other for every file', () => {
    // A frame of the page is named by its `t`: a new server sample with another name fails here.
    for (const file of files.filter((name) => !fromServer(name)))
      expect(`${(JSON.parse(read(file)) as { t: string }).t}.json`).toBe(file);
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

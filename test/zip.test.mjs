import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { zipEntries } from '../scripts/lib/zip.mjs';

/** Składa mały ZIP w pamięci: pierwszy plik skompresowany, drugi bez kompresji. */
function makeZip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [i, [name, content]] of files.entries()) {
    const raw = Buffer.from(content);
    const method = i === 0 ? 8 : 0;
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(method, 8); local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(method, 10); dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(nameBuf.length, 28); dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dirBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dirBytes, end]);
}

test('zipEntries reads stored and deflated files', () => {
  const zip = makeZip([['konzum/prices.csv', 'a,b\n1,2\n'], ['lidl/stores.csv', 'żółw']]);
  const entries = zipEntries(zip);
  assert.deepEqual(entries.map((e) => e.name), ['konzum/prices.csv', 'lidl/stores.csv']);
  assert.equal(entries[0].read().toString(), 'a,b\n1,2\n');
  assert.equal(entries[1].read().toString('utf8'), 'żółw');
});

test('zipEntries rejects data that is not a zip', () => {
  assert.throws(() => zipEntries(Buffer.from('definitely not a zip file at all')), /not a zip/);
});

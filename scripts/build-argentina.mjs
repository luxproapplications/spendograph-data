// Pobiera najnowsze dzienne archiwum SEPA (Precios Claros) i zapisuje <out>/grocery/AR.json.
// Gdy się nie uda, zostaje wczorajsza paczka z opublikowanej strony.
// Użycie: node scripts/build-argentina.mjs --out site [--fallback-url https://...] [--zip lokalny.zip --date 2026-12-07]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chainName, chainRows, toPack } from './lib/argentina.mjs';
import { aggregate } from './lib/serbia.mjs';
import { zipEntries } from './lib/zip.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const out = args.out ?? 'site';
const UA = 'spendograph-data/1.0 (https://github.com/luxproapplications/spendograph-data; open price data pipeline)';
const BASE = 'https://datos.produccion.gob.ar/dataset/6f47ec76-d1ce-4e34-a7e1-621fe9b1d0b5/resource';
// adresy z katalogu datos.gob.ar (zasób na dzień tygodnia, nadpisywany codziennie)
const DAYS = [
  '0a9069a9-06e8-4f98-874d-da5578693290/download/sepa_lunes.zip', '9dc06241-cc83-44f4-8e25-c9b1636b8bc8/download/sepa_martes.zip',
  '1e92cd42-4f94-4071-a165-62c4cb2ce23c/download/sepa_miercoles.zip', 'd076720f-a7f0-4af8-b1d6-1b99d5a90c14/download/sepa_jueves.zip',
  '91bc072a-4726-44a1-85ec-4a8467aad27e/download/sepa_viernes.zip', 'b3c3da5d-213d-41e7-8d74-f23fda0a3c30/download/sepa_sabado.zip',
  'f8e75128-515a-436e-bf8d-5c63a62f2005/download/sepa_domingo.zip',
].map((p) => `${BASE}/${p}`);
const MIN_CHAINS_LOADED = 4;
const MIN_PRODUCTS = 500;
const MIN_COMPARE = 3;

const get = async (url, init = {}) => {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(900_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res;
};

async function newestArchive() {
  const heads = await Promise.all(DAYS.map(async (url) => {
    try { return { url, modified: new Date((await get(url, { method: 'HEAD' })).headers.get('last-modified')) }; } catch { return null; }
  }));
  const latest = heads.filter((h) => h && !Number.isNaN(h.modified.getTime())).sort((a, b) => b.modified - a.modified)[0];
  if (!latest) throw new Error('no SEPA archive reachable');
  return { url: latest.url, date: latest.modified.toISOString().slice(0, 10) };
}

const target = `${out}/grocery/AR.json`;
await mkdir(`${out}/grocery`, { recursive: true });
try {
  let buffer;
  let date;
  if (args.zip) {
    buffer = await readFile(args.zip);
    date = args.date ?? new Date().toISOString().slice(0, 10);
  } else {
    const archive = await newestArchive();
    console.log(`AR: archive ${archive.date}`);
    buffer = Buffer.from(await (await get(archive.url)).arrayBuffer());
    date = archive.date;
  }
  const byChain = new Map();
  for (const outer of zipEntries(buffer).filter((e) => e.name.endsWith('.zip'))) {
    const inner = zipEntries(outer.read());
    const file = (name) => inner.find((e) => e.name === name);
    const names = file('comercio.csv')?.read().toString('utf8').split(/\r?\n/).slice(1)
      .filter((l) => /^\d/.test(l)).map((l) => l.split('|').slice(3, 5).join(' ')).join(' ');
    const chain = names && chainName(names);
    if (!chain || !file('productos.csv')) continue;
    const rows = chainRows(file('productos.csv').read(), date);
    console.log(`${chain}: ${rows.length} grocery products with EAN`);
    byChain.set(chain, [...(byChain.get(chain) ?? []), ...rows]);
  }
  if (byChain.size < MIN_CHAINS_LOADED) throw new Error(`only ${byChain.size} chains loaded`);
  const products = aggregate(byChain, MIN_COMPARE);
  if (products.size < MIN_PRODUCTS) throw new Error(`only ${products.size} comparable products`);
  const pack = toPack(products, date);
  await writeFile(target, pack);
  console.log(`AR: ${byChain.size} chains, ${products.size} products sold by at least ${MIN_COMPARE}, ${(pack.length / 1e6).toFixed(2)} MB`);
} catch (error) {
  console.error(`AR: ${error.message}`);
  if (!args['fallback-url']) process.exit(1);
  try {
    const previous = await (await get(`${args['fallback-url']}/grocery/AR.json`)).text();
    JSON.parse(previous);
    await writeFile(target, previous);
    console.error('AR: kept the previously published pack');
  } catch (fallbackError) {
    console.error(`AR: no previous pack either (${fallbackError.message})`);
  }
}

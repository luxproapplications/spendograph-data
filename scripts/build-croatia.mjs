// Pobiera najnowsze dzienne archiwum cenników chorwackich sieci z cijene.dev i zapisuje <out>/grocery/HR.json.
// Gdy się nie uda, zostaje wczorajsza paczka z opublikowanej strony.
// Użycie: node scripts/build-croatia.mjs --out site [--fallback-url https://...] [--zip lokalny.zip]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { CHAINS, chainRows, toPack } from './lib/croatia.mjs';
import { aggregate } from './lib/serbia.mjs';
import { zipEntries } from './lib/zip.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const out = args.out ?? 'site';
const UA = 'spendograph-data/1.0 (https://github.com/luxproapplications/spendograph-data; open price data pipeline)';
const MIN_CHAINS_LOADED = 5;
const MIN_PRODUCTS = 500;
const MIN_COMPARE = 3; // produkt musi być w co najmniej tylu sieciach
const MAX_BYTES = 600 * 1024 * 1024;

const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(900_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res;
};

async function newestArchive() {
  const list = (await (await get('https://api.cijene.dev/v0/list')).json()).archives ?? [];
  const latest = list.filter((a) => a.size < MAX_BYTES).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!latest) throw new Error('no archive in the list');
  return latest;
}

const target = `${out}/grocery/HR.json`;
await mkdir(`${out}/grocery`, { recursive: true });
try {
  let buffer;
  let date;
  if (args.zip) {
    buffer = await readFile(args.zip);
    date = args.date ?? new Date().toISOString().slice(0, 10);
  } else {
    const archive = await newestArchive();
    console.log(`HR: archive ${archive.date}, ${(archive.size / 1e6).toFixed(0)} MB`);
    buffer = Buffer.from(await (await get(archive.url)).arrayBuffer());
    date = archive.date;
  }
  const entries = zipEntries(buffer);
  const byChain = new Map();
  for (const [code, name] of CHAINS) {
    const products = entries.find((e) => e.name === `${code}/products.csv`);
    const prices = entries.find((e) => e.name === `${code}/prices.csv`);
    if (!products || !prices) { console.error(`${name}: missing files`); continue; }
    const rows = chainRows(products.read().toString('utf8'), prices.read().toString('utf8'), date);
    console.log(`${name}: ${rows.length} grocery products with EAN`);
    if (rows.length) byChain.set(name, rows);
  }
  if (byChain.size < MIN_CHAINS_LOADED) throw new Error(`only ${byChain.size} chains loaded`);
  const products = aggregate(byChain, MIN_COMPARE);
  if (products.size < MIN_PRODUCTS) throw new Error(`only ${products.size} comparable products`);
  const pack = toPack(products, date);
  await writeFile(target, pack);
  console.log(`HR: ${byChain.size} chains, ${products.size} products sold by at least ${MIN_COMPARE}, ${(pack.length / 1e6).toFixed(2)} MB`);
} catch (error) {
  console.error(`HR: ${error.message}`);
  if (!args['fallback-url']) process.exit(1);
  try {
    const previous = await (await get(`${args['fallback-url']}/grocery/HR.json`)).text();
    JSON.parse(previous);
    await writeFile(target, previous);
    console.error('HR: kept the previously published pack');
  } catch (fallbackError) {
    // brak chorwackiej paczki nie może zatrzymać publikacji reszty
    console.error(`HR: no previous pack either (${fallbackError.message})`);
  }
}

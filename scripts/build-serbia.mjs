// Pobiera cenniki serbskich sieci z data.gov.rs i zapisuje <out>/grocery/RS.json. Gdy się nie uda, zostaje wczorajsza paczka
// z opublikowanej strony. Użycie: node scripts/build-serbia.mjs --out site [--fallback-url https://...]
import { mkdir, writeFile } from 'node:fs/promises';
import { aggregate, chainName, MIN_CHAINS, parseCsv, toPack } from './lib/serbia.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const out = args.out ?? 'site';
const UA = 'spendograph-data/1.0 (https://github.com/luxproapplications/spendograph-data; open price data pipeline)';
const MIN_CHAINS_LOADED = 3; // mniej sieci to nie porównanie
const MIN_PRODUCTS = 500;
const MAX_BYTES = 80 * 1024 * 1024;

const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res;
};

async function datasets() {
  const all = [];
  let url = 'https://data.gov.rs/api/1/datasets/?q=' + encodeURIComponent('Ценовници производа према Правилнику') + '&page_size=100';
  while (url) {
    const page = await (await get(url)).json();
    all.push(...page.data);
    url = page.next_page;
  }
  return all.filter((d) => /ценовници производа/i.test(d.title));
}

const target = `${out}/grocery/RS.json`;
await mkdir(`${out}/grocery`, { recursive: true });
try {
  const byChain = new Map();
  for (const set of await datasets()) {
    const chain = chainName(set.organization?.name);
    if (!chain) continue;
    const csv = (set.resources ?? []).filter((r) => r.format === 'csv').sort((a, b) => String(b.last_modified).localeCompare(String(a.last_modified)))[0];
    if (!csv) continue;
    try {
      const body = await (await get(csv.url)).arrayBuffer();
      if (body.byteLength > MAX_BYTES) throw new Error(`file too large: ${body.byteLength}`);
      const rows = parseCsv(new TextDecoder('utf-8').decode(body));
      const newest = rows.map((r) => r.date ?? '').sort().at(-1);
      console.log(`${chain}: ${rows.length} current prices, newest ${newest ?? '-'}`);
      if (rows.length) byChain.set(chain, rows);
    } catch (error) {
      console.error(`${chain}: ${error.message}`);
    }
  }
  if (byChain.size < MIN_CHAINS_LOADED) throw new Error(`only ${byChain.size} chains loaded`);
  const products = aggregate(byChain, MIN_CHAINS);
  if (products.size < MIN_PRODUCTS) throw new Error(`only ${products.size} comparable products`);
  const pack = toPack(products, new Date().toISOString().slice(0, 10));
  await writeFile(target, pack);
  console.log(`RS: ${byChain.size} chains, ${products.size} products sold by at least ${MIN_CHAINS}, ${(pack.length / 1e6).toFixed(2)} MB`);
} catch (error) {
  console.error(`RS: ${error.message}`);
  if (!args['fallback-url']) process.exit(1);
  try {
    const previous = await (await get(`${args['fallback-url']}/grocery/RS.json`)).text();
    JSON.parse(previous);
    await writeFile(target, previous);
    console.error('RS: kept the previously published pack');
  } catch (fallbackError) {
    // brak serbskiej paczki nie może zatrzymać publikacji paliw i kafelków
    console.error(`RS: no previous pack either (${fallbackError.message})`);
  }
}

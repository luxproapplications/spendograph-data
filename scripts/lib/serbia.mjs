// Obowiązkowe cenniki serbskich sieci z data.gov.rs (Serbska licencja otwartych danych) zamienione na małą paczkę:
// ceny produktów (kod EAN) sprzedawanych przez co najmniej kilka sieci, bo tylko takie da się porównać.

export const MIN_CHAINS = 3;

/** Nazwy wydawców na portalu -> szyld sklepu (tak jak w OpenStreetMap). Inni wydawcy są pomijani. */
const CHAINS = [
  [/delhaize/i, 'Maxi'], [/idea marketi/i, 'IDEA'], [/univerexport/i, 'Univerexport'], [/^lidl/i, 'Lidl'],
  [/^aman/i, 'Aman'], [/gomex/i, 'Gomex'], [/dm drogerie/i, 'dm'], [/metro cash/i, 'METRO'],
];

export const chainName = (organization) => CHAINS.find(([pattern]) => pattern.test(organization ?? ''))?.[1] ?? null;

/** "1.234,50", "1234.50", "99,9" -> grosze (para); puste i zero to brak ceny. */
export function parsePrice(text) {
  let t = String(text ?? '').trim().replace(/\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const value = Number(t);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : null;
}

const parseDate = (text) => {
  const m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/.exec(String(text ?? '').trim());
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(text ?? '') ? text.slice(0, 10) : null;
};

/** Pola rozdzielone średnikiem; pole w cudzysłowie może zawierać średnik, a "" to cudzysłów. */
function splitLine(line) {
  const fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ';') { fields.push(field); field = ''; } else field += c;
  }
  fields.push(field);
  return fields;
}

/** Aktualne wiersze cennika: "VAZECI_CENOVNIK", a gdy go brak, najnowsza migawka miesięczna. */
export function parseCsv(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const head = splitLine(lines[0]).map((h) => h.trim().toLowerCase());
  const col = (name) => head.indexOf(name.toLowerCase());
  const idx = {
    ean: col('Barkod proizvoda'), name: col('Naziv proizvoda'), date: col('Datum cenovnika'), regular: col('Redovna cena'),
    promo: col('Snižena cena'), to: col('Datum kraja sniženja'), kind: col('VRSTA_CENOVNIKA'),
  };
  if (idx.ean < 0 || idx.name < 0 || idx.regular < 0) return [];
  const rows = lines.slice(1).map(splitLine);
  const current = rows.filter((r) => /vazeci|važeći/i.test(r[idx.kind] ?? ''));
  let selected = current;
  if (!current.length) {
    const newest = rows.map((r) => parseDate(r[idx.date]) ?? '').sort().at(-1);
    selected = rows.filter((r) => (parseDate(r[idx.date]) ?? '') === newest);
  }
  const out = [];
  for (const r of selected) {
    const ean = (r[idx.ean] ?? '').trim();
    const regular = parsePrice(r[idx.regular]);
    const name = (r[idx.name] ?? '').trim();
    if (!/^\d{8,14}$/.test(ean) || /^0+$/.test(ean) || regular === null || !name) continue;
    const promo = idx.promo < 0 ? null : parsePrice(r[idx.promo]);
    out.push({
      ean, name, date: parseDate(r[idx.date]), regular,
      promo: promo !== null && promo < regular ? promo : null,
      promoTo: promo !== null && promo < regular ? parseDate(r[idx.to]) : null,
    });
  }
  return out;
}

const effective = (e) => e.promo ?? e.regular;

/** byChain: Map(sieć -> wiersze). Zwraca produkty z co najmniej `minChains` sieci; w sieci liczy się najtańszy wpis. */
export function aggregate(byChain, minChains = MIN_CHAINS) {
  const products = new Map();
  for (const [chain, rows] of byChain) {
    for (const row of rows) {
      if (!products.has(row.ean)) products.set(row.ean, { name: row.name, chains: new Map() });
      const product = products.get(row.ean);
      const seen = product.chains.get(chain);
      if (!seen || effective(row) < effective(seen)) product.chains.set(chain, row);
    }
  }
  return new Map([...products].filter(([, p]) => p.chains.size >= minChains));
}

/** Zwarta paczka: sklepy i produkty raz, a ceny jako [produkt, sklep, cena zwykła, cena promocyjna?, koniec promocji?]. */
export function toPack(products, generated) {
  const stores = [];
  const list = [];
  const prices = [];
  for (const [ean, product] of [...products].sort((a, b) => a[0].localeCompare(b[0]))) {
    const p = list.push([ean, product.name]) - 1;
    for (const [chain, row] of product.chains) {
      if (!stores.includes(chain)) stores.push(chain);
      const entry = [p, stores.indexOf(chain), row.regular];
      if (row.promo !== null) entry.push(row.promo, row.promoTo);
      prices.push(entry);
    }
  }
  return JSON.stringify({
    version: 1, country: 'RS', currency: 'RSD', generated,
    attribution: 'data.gov.rs: cenovnici trgovaca (Srpska licenca za otvorene podatke), downloaded and aggregated by spendograph-data',
    stores, products: list, prices,
  });
}

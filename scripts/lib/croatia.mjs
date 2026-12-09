// Obowiązkowe cenniki chorwackich sieci (NN 75/2025, od 2026 NN 101/2026), zebrane i oczyszczone przez cijene.dev
// (dzienne archiwum ZIP: <sieć>/{stores,products,prices}.csv), zamienione na małą paczkę cen produktów spożywczych
// sprzedawanych przez co najmniej kilka sieci. Wspólna agregacja i format paczki jak dla Serbii.

/** Sieci spożywcze (kody folderów w archiwum). Drogerie, stacje paliw, kioski i sklepy zoologiczne są pomijane. */
export const CHAINS = new Map([
  ['konzum', 'Konzum'], ['lidl', 'Lidl'], ['plodine', 'Plodine'], ['kaufland', 'Kaufland'], ['spar', 'Spar'], ['tommy', 'Tommy'],
  ['studenac', 'Studenac'], ['eurospin', 'Eurospin'], ['ktc', 'KTC'], ['metro', 'Metro'], ['ribola', 'Ribola'], ['ntl', 'NTL'],
  ['boso', 'Boso'], ['stanic', 'Diskont Stanić'], ['lorenco', 'Lorenco'], ['roto', 'Roto'], ['zabac', 'Žabac'], ['vrutak', 'Vrutak'],
  ['pivac', 'Pivac'], ['bure', 'Bure'], ['branka', 'Branka'], ['dukat', 'Dukat'], ['stridon', 'Stridon'], ['gavranovic', 'Gavranović'],
  ['jadranka_trgovina', 'Jadranka Trgovina'], ['djelo_vodice', 'Djelo Vodice'], ['trgovina-krk', 'Trgovina Krk'],
]);

const fold = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toUpperCase();

// ogólne produkty spożywcze: odrzucamy chemię, kosmetyki i drobiazgi domowe po słowach w nazwie
const NON_FOOD = /\b(SAMPON|DETERDZENT|OMEKSIVAC|ZUBNA PASTA|SAPUN|DEZODORANS|PELENE|TAMPON|ULOSCI|BATERIJ|ZARULJ|WC PAPIR|TOALET\w* PAPIR|KOZMET|GEL ZA TUSIRANJE|GEL TUS|TUS GEL|PRASAK ZA PRANJE|KAPSULE ZA PRANJE|SREDSTVO ZA|ODSTRANJIVAC|KUHINJSKE ZAGLADICE|KUHINJSKI RUBCICI|PAPIRNATI RUBCICI|RUKAVICE|VRECE ZA SMECE)\b/;

export const isGrocery = (name) => !NON_FOOD.test(fold(name));

/** Jedna linia CSV (przecinek, pola w cudzysłowie mogą mieć przecinki, "" to cudzysłów). */
export function parseCsvLine(line) {
  const fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { fields.push(field); field = ''; } else field += c;
  }
  fields.push(field);
  return fields;
}

const lines = (text) => text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());

const cents = (text) => {
  const value = Number(String(text ?? '').trim());
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : null;
};

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

/**
 * Wiersze jednej sieci: po jednym na produkt z prawdziwym kodem EAN. Cena zwykła to mediana cen bazowych ze sklepów sieci;
 * promocja liczy się, gdy ma ją co najmniej połowa sklepów, które sprzedają ten produkt (inaczej to promocja jednej placówki).
 */
export function chainRows(productsCsv, pricesCsv, date) {
  const products = new Map();
  for (const line of lines(productsCsv).slice(1)) {
    const [id, barcode, name] = parseCsvLine(line);
    if (!/^\d{8,14}$/.test(barcode ?? '') || /^0+$/.test(barcode) || !name?.trim() || !isGrocery(name)) continue;
    products.set(id, { ean: barcode, name: name.trim() });
  }
  const collected = new Map();
  for (const line of lines(pricesCsv).slice(1)) {
    const f = parseCsvLine(line);
    const product = products.get(f[1]);
    if (!product) continue;
    const price = cents(f[2]);
    if (price === null) continue;
    const anchor = cents(f[5]);
    const regular = anchor !== null && anchor >= price ? anchor : price;
    const special = cents(f[6]);
    if (!collected.has(f[1])) collected.set(f[1], { regular: [], promo: [] });
    const entry = collected.get(f[1]);
    entry.regular.push(regular);
    if (special !== null && special < regular) entry.promo.push(special);
  }
  const rows = [];
  for (const [id, entry] of collected) {
    const hasPromo = entry.promo.length > 0 && entry.promo.length * 2 >= entry.regular.length;
    rows.push({ ...products.get(id), date, regular: median(entry.regular), promo: hasPromo ? median(entry.promo) : null, promoTo: null });
  }
  return rows;
}

/** Zwarta paczka w tym samym formacie co serbska (ceny w centach). */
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
    version: 1, country: 'HR', currency: 'EUR', generated,
    attribution: 'Croatian retailers\' mandatory price lists (NN 75/2025, NN 101/2026), collected and cleaned by cijene.dev, aggregated by spendograph-data',
    stores, products: list, prices,
  });
}

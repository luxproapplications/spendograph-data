// Argentyna: SEPA / Precios Claros (Secretaría de Industria y Comercio, CC BY 4.0). Dzienne archiwum zawiera
// zagnieżdżone ZIP-y, po jednym na firmę: comercio.csv, sucursales.csv, productos.csv (separator |).

/** Znane sieci spożywcze: [wzorzec w nazwie firmy lub banderze, nazwa na szyldzie]. Stacje paliw i nieznane firmy są pomijane. */
const CHAINS = [
  [/carrefour/i, 'Carrefour'], [/\bcoto\b/i, 'Coto'], [/jumbo|disco|\bvea\b/i, 'Jumbo, Disco, Vea'], [/\bdia\b/i, 'DIA'],
  [/anonima|an[oó]nima|topsy/i, 'La Anónima'], [/changomas|changom[aá]s/i, 'Changomás'], [/cooperativa obrera/i, 'La Cooperativa Obrera'],
  [/comod[ií]n/i, 'Comodín'], [/toledo/i, 'Toledo'], [/mariano max/i, 'Mariano Max'], [/california/i, 'California'],
  [/unicoop/i, 'Unicoop'],
];

export const chainName = (banners) => CHAINS.find(([re]) => re.test(banners))?.[1] ?? null;

// ogólne produkty spożywcze: chemia, higiena i drobiazgi domowe odpadają po słowach w nazwie
const fold = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const NON_FOOD = new RegExp(
  '\\b(' + [
    'ESPONJA', 'FIBRA', 'DETERGENTE', 'LAVANDINA', 'SUAVIZANTE', 'SHAMPOO', 'ACONDICIONADOR', 'JABON', 'DESODORANTE',
    'PAPEL HIGIENICO', 'PANAL', 'PANALES', 'TOALLITAS', 'TOALLAS', 'LIMPIADOR', 'DESINFECTANTE', 'INSECTICIDA', 'AMBIENTADOR',
    'PILA', 'PILAS', 'LAMPARA', 'BOLSAS? (DE )?RESIDUOS', 'CEPILLO', 'PASTA DENTAL', 'CREMA DENTAL', 'ENJUAGUE', 'AFEITAR',
    'TAMPONES', 'PROTECTOR DIARIO', 'ALCOHOL EN GEL', 'FILTRO', 'ROLLO COCINA', 'SERVILLETAS', 'ESCOBA', 'TRAPO', 'REPASADOR',
    'LUSTRAMUEBLES', 'QUITAMANCHAS',
  ].join('|') + ')\\b',
);

const MAX_SAMPLE = 40; // tyle sklepów jednej sieci wystarcza do mediany

const cents = (text) => {
  const value = Number(String(text ?? '').trim().replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : null;
};

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

/**
 * Wiersze jednej firmy z productos.csv (Buffer, bo plik bywa większy niż limit napisu w V8). Tylko produkty z prawdziwym kodem EAN;
 * cena zwykła to mediana cen listowych ze sklepów, promocja liczy się, gdy ma ją co najmniej połowa z nich.
 */
export function chainRows(buffer, date) {
  const byEan = new Map();
  let start = 0;
  let first = true;
  while (start < buffer.length) {
    let end = buffer.indexOf(10, start);
    if (end < 0) end = buffer.length;
    const line = buffer.toString('utf8', start, end).replace(/\r$/, '');
    start = end + 1;
    if (first) { first = false; continue; }
    const f = line.split('|');
    if (f.length < 14 || f[4] !== '1' || !/^\d{8,14}$/.test(f[3]) || /^0+$/.test(f[3])) continue;
    const price = cents(f[9]);
    if (price === null) continue;
    let entry = byEan.get(f[3]);
    if (!entry) byEan.set(f[3], (entry = { name: f[5].trim(), regular: [], promo: [] }));
    if (entry.regular.length >= MAX_SAMPLE) continue;
    entry.regular.push(price);
    const promo = cents(f[13]);
    if (promo !== null && promo < price) entry.promo.push(promo);
  }
  const rows = [];
  for (const [ean, e] of byEan) {
    if (!e.name || NON_FOOD.test(fold(e.name))) continue;
    const hasPromo = e.promo.length > 0 && e.promo.length * 2 >= e.regular.length;
    rows.push({ ean, name: e.name, date, regular: median(e.regular), promo: hasPromo ? median(e.promo) : null, promoTo: null });
  }
  return rows;
}

import { packJson } from './pack.mjs';

export const toPack = (products, generated) => packJson({
  country: 'AR', currency: 'ARS',
  attribution: 'Precios Claros - Base SEPA, Secretaría de Industria y Comercio de Argentina (CC BY 4.0), aggregated by spendograph-data',
}, products, generated);

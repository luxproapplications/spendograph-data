import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, chainName, parseCsv, parsePrice, toPack } from '../scripts/lib/serbia.mjs';

const HEAD = 'KATEGORIJA;NAZIV KATEGORIJE;Naziv proizvoda;Robna marka;Barkod proizvoda;Jedinica mere;Naziv trgovca - formata;Datum cenovnika;Redovna cena;Cena po jedinici mere;Snižena cena;Datum početka sniženja;Datum kraja sniženja;Stopa PDV;VRSTA_CENOVNIKA';
const row = (name, ean, date, price, promo = '', from = '', to = '', kind = 'VAZECI_CENOVNIK') =>
  `1;Mleko;${name};X;${ean};KOM;Gomex doo;${date};${price};${price};${promo};${from};${to};10;${kind}`;

test('only the current price list is used, monthly snapshots are history', () => {
  const rows = parseCsv('﻿' + [HEAD, row('MLEKO 1L', '8600000000001', '01-09-2026', '100.00', '', '', '', 'MESECNI_PRESEK'), row('MLEKO 1L', '8600000000001', '30-11-2026', '129.99')].join('\r\n'));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { ean: '8600000000001', name: 'MLEKO 1L', date: '2026-11-30', regular: 12999, promo: null, promoTo: null });
});

test('without a current list the newest monthly snapshot counts', () => {
  const rows = parseCsv([HEAD, row('A', '8600000000001', '01-10-2026', '10', '', '', '', 'MESECNI_PRESEK'), row('A', '8600000000001', '01-11-2026', '12', '', '', '', 'MESECNI_PRESEK')].join('\n'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].regular, 1200);
});

test('promotions keep their end date and bad rows are dropped', () => {
  const rows = parseCsv([HEAD, row('SIR 250G', '8600000000002', '30-11-2026', '517.99', '379.99', '31-08-2026', '13-12-2026'), row('BEZ BARKODA', '', '30-11-2026', '5'), row('ZERO', '8600000000003', '30-11-2026', '0')].join('\n'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].promo, 37999);
  assert.equal(rows[0].promoTo, '2026-12-13');
});

test('quoted fields with separators and decimal commas are read', () => {
  const rows = parseCsv([HEAD, row('"CIPS; PAPRIKA 90G"', '8600000000004', '30-11-2026', '"1.234,50"')].join('\n'));
  assert.equal(rows[0].name, 'CIPS; PAPRIKA 90G');
  assert.equal(rows[0].regular, 123450);
  assert.equal(parsePrice('99,9'), 9990);
});

test('retail chains are named as on the shop fronts; others are ignored', () => {
  assert.equal(chainName('DELHAIZE SERBIA DOO BEOGRAD'), 'Maxi');
  assert.equal(chainName('IDEA MARKETI doo'), 'IDEA');
  assert.equal(chainName('Luki komerc'), null);
});

test('the pack keeps only products that at least three chains sell', () => {
  const entry = (ean, regular) => ({ ean, name: 'P' + ean, date: '2026-11-30', regular, promo: null, promoTo: null });
  const byChain = new Map([
    ['Maxi', [entry('1111111111111', 100), entry('2222222222222', 50)]],
    ['IDEA', [entry('1111111111111', 110)]],
    ['Aman', [entry('1111111111111', 90), entry('1111111111111', 95)]],
  ]);
  const pack = JSON.parse(toPack(aggregate(byChain, 3), '2026-11-30'));
  assert.equal(pack.version, 1);
  assert.equal(pack.country, 'RS');
  assert.deepEqual([...pack.stores].sort(), ['Aman', 'IDEA', 'Maxi']);
  assert.equal(pack.products.length, 1);
  assert.equal(pack.prices.length, 3);
  // przy dwóch wpisach tej samej sieci liczy się tańszy
  const aman = pack.prices.find((p) => pack.stores[p[1]] === 'Aman');
  assert.equal(aman[2], 90);
});

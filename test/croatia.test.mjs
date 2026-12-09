import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAINS, chainRows, isGrocery, parseCsvLine, toPack } from '../scripts/lib/croatia.mjs';
import { aggregate } from '../scripts/lib/serbia.mjs';

const PRODUCTS = 'product_id,barcode,name,brand,category,unit,quantity\n' + [
  '1,3856021300547,"MLIJEKO 1L, SVJEŽE",DUKAT,,l,1 l',
  '2,konzum:2,SVJEŽI KRUH,,,kom,1 kom',
  '3,8009750222771,SAMPON ZA KOSU 250ml,X,,ko,0.25 l',
  '4,3859888163645,ROGAČ MLJEVENI 200g,ŠAFRAM,,ko,0.20 kg',
].join('\n');
const PRICES = 'store_id,product_id,price,unit_price,best_price_30,anchor_price,special_price,available,special_sale_type,anchor_price_date\n' + [
  'A,1,1.00,1.00,,1.20,1.00,,Akcijska prodaja,',
  'B,1,1.10,1.10,,1.10,,,,',
  'C,1,1.20,1.20,,1.20,,,,',
  'A,2,0.80,0.80,,0.80,,,,',
  'A,3,3.50,14,,3.50,,,,',
  'A,4,1.15,5.75,,1.15,,,,',
  'B,4,1.25,6.25,,1.25,,,,',
  'A,99,5.00,5,,5.00,,,,',
].join('\n');

test('CSV lines handle quoted commas and doubled quotes', () => {
  assert.deepEqual(parseCsvLine('1,"MLIJEKO 1L, SVJEŽE",x'), ['1', 'MLIJEKO 1L, SVJEŽE', 'x']);
  assert.deepEqual(parseCsvLine('a,"b ""c"" d",'), ['a', 'b "c" d', '']);
});

test('only grocery chains are used, drugstores, fuel and kiosks are not', () => {
  for (const c of ['konzum', 'lidl', 'plodine', 'kaufland', 'spar', 'tommy', 'studenac']) assert.ok(CHAINS.has(c), c);
  for (const c of ['dm', 'bipa', 'mueller', 'ina', 'petrol', 'tisak', 'zoocity', 'petcentar', 'inovine']) assert.ok(!CHAINS.has(c), c);
});

test('non-food products are dropped by name', () => {
  assert.equal(isGrocery('MLIJEKO 1L SVJEŽE'), true);
  assert.equal(isGrocery('SAMPON ZA KOSU 250ml'), false);
  assert.equal(isGrocery('DETERDŽENT ZA RUBLJE 2kg'), false);
});

test('chain rows: EAN only, medians over stores, promo from special price, non-food and unknown products skipped', () => {
  const rows = chainRows(PRODUCTS, PRICES, '2026-12-09');
  const byEan = Object.fromEntries(rows.map((r) => [r.ean, r]));
  assert.deepEqual(Object.keys(byEan).sort(), ['3856021300547', '3859888163645']);
  // mleko: ceny regularne 1,20 / 1,10 / 1,20 -> mediana 1,20; promocja tylko w jednym z trzech sklepów, więc nie jest typowa
  assert.equal(byEan['3856021300547'].regular, 120);
  assert.equal(byEan['3856021300547'].promo, null);
  // rogač: dwa sklepy, mediana to średnia
  assert.equal(byEan['3859888163645'].regular, 120);
});

test('a promotion that most stores of the chain have becomes the chain promotion', () => {
  const prices = 'store_id,product_id,price,unit_price,best_price_30,anchor_price,special_price,available,special_sale_type,anchor_price_date\n' + [
    'A,1,1.00,1,,1.20,1.00,,x,', 'B,1,1.00,1,,1.20,1.00,,x,', 'C,1,1.20,1,,1.20,,,,',
  ].join('\n');
  const [row] = chainRows(PRODUCTS, prices, '2026-12-09');
  assert.equal(row.regular, 120);
  assert.equal(row.promo, 100);
});

test('the pack is Croatian, in euro cents, and only has products of at least three chains', () => {
  const entry = (ean, regular) => ({ ean, name: 'P' + ean, date: '2026-12-09', regular, promo: null, promoTo: null });
  const byChain = new Map([
    ['Konzum', [entry('3856021300547', 120)]], ['Lidl', [entry('3856021300547', 110), entry('3859888163645', 90)]], ['Plodine', [entry('3856021300547', 115)]],
  ]);
  const pack = JSON.parse(toPack(aggregate(byChain, 3), '2026-12-09'));
  assert.equal(pack.country, 'HR');
  assert.equal(pack.currency, 'EUR');
  assert.equal(pack.products.length, 1);
  assert.equal(pack.prices.length, 3);
});

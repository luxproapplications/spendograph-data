import test from 'node:test';
import assert from 'node:assert/strict';
import { chainName, chainRows } from '../scripts/lib/argentina.mjs';

const HEAD = 'id_comercio|id_bandera|id_sucursal|id_producto|productos_ean|productos_descripcion|productos_cantidad_presentacion|productos_unidad_medida_presentacion|productos_marca|productos_precio_lista|productos_precio_referencia|productos_cantidad_referencia|productos_unidad_medida_referencia|productos_precio_unitario_promo1|productos_leyenda_promo1|productos_precio_unitario_promo2|productos_leyenda_promo2';
const row = (branch, id, ean, name, price, promo = '') => `1|1|${branch}|${id}|${ean}|${name}|1|un|X|${price}|${price}|1|un|${promo}||`;
const csv = (...rows) => Buffer.from([HEAD, ...rows].join('\n'));

test('banner names become shop-front chain names; fuel stations and unknown firms are ignored', () => {
  assert.equal(chainName('Express / Maxi / Hipermercado Carrefour / Market'), 'Carrefour');
  assert.equal(chainName('COTO CICSA'), 'Coto');
  assert.equal(chainName('Vea / Disco / Jumbo'), 'Jumbo, Disco, Vea');
  assert.equal(chainName('Axion Energy'), null);
});

test('only real EAN products count; price is the median over branches in cents', () => {
  const rows = chainRows(csv(
    row(1, '7792180001641', 1, 'ACEITE GIRASOL', '4000.00'),
    row(2, '7792180001641', 1, 'ACEITE GIRASOL', '4290.00'),
    row(3, '7792180001641', 1, 'ACEITE GIRASOL', '4500.00'),
    row(1, '123', 0, 'PRODUCTO INTERNO', '10.00'),
    row(1, '7794321073609', 1, 'FIBRA ESPONJA LISA TASK', '1390.00'),
    row(1, '7798048720488', 1, 'LENTEJON', '0.00'),
  ), '2026-12-09');
  assert.deepEqual(rows.map((r) => r.ean), ['7792180001641']);
  assert.equal(rows[0].regular, 429000);
  assert.equal(rows[0].promo, null);
});

test('a promotion in at least half of the branches is the chain promotion', () => {
  const [r] = chainRows(csv(
    row(1, '7792180001641', 1, 'ACEITE', '4000.00', '3000.00'),
    row(2, '7792180001641', 1, 'ACEITE', '4000.00', '3200.00'),
    row(3, '7792180001641', 1, 'ACEITE', '4000.00'),
  ), '2026-12-09');
  assert.equal(r.regular, 400000);
  assert.equal(r.promo, 310000);
});

test('decimal commas and CRLF are tolerated', () => {
  const buf = Buffer.from([HEAD, '1|1|1|7792180001641|1|LECHE|1|un|X|1234,50|1|1|un|||'].join('\r\n'));
  assert.equal(chainRows(buf, '2026-12-09')[0].regular, 123450);
});

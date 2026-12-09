/** Zwarta paczka cen (format 1): sklepy i produkty raz, ceny jako [produkt, sklep, zwykła, promocja?, koniec promocji?]. */
export function packJson({ country, currency, attribution }, products, generated) {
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
  return JSON.stringify({ version: 1, country, currency, generated, attribution, stores, products: list, prices });
}

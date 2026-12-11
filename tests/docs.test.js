// node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { rubToWords, buildDoc, paymentString, cp1251 } = require('../www/docs.js');

const www = path.join(__dirname, '..', 'www');
const SELLERS = vm.runInNewContext(fs.readFileSync(path.join(www, 'sellers.js'), 'utf8') + ';SELLERS');
const [nenashev, pleshkov] = SELLERS;
const lines = [{ name: 'AQD КАНО / CANO Смеситель для раковины S, хром <b>', art: 'CAN0100', qty: 2, unit: 'шт', price: 8900, img: 'img/can0100.webp' }];

test('only two sellers: ИП Ненашев (НДС 22%) and ИП Плешков (без НДС)', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(SELLERS.map((s) => [s.inn, s.vatRate]))), [['231293175004', 22], ['233303193866', 0]]);
  for (const f of fs.readdirSync(www).filter((f) => /\.(js|html|css)$/.test(f))) {
    assert.doesNotMatch(fs.readFileSync(path.join(www, f), 'utf8'), /АМАНА|КЕРБЕР|2308297407|2308293988|TECE/i, f);
  }
});

test('rubToWords', () => {
  assert.strictEqual(rubToWords(17800), 'Семнадцать тысяч восемьсот рублей 00 копеек');
});

test('invoice from ИП Ненашев: AQ number, bank requisites, VAT 22%, escaped names, Amana logo', () => {
  const h = buildDoc({ kind: 'invoice', seller: nenashev, lines, no: 'AQ-000001', date: '2026-12-11', opts: { photos: true, arts: true } });
  assert.match(h, /<h1>Счёт на оплату<\/h1>/);
  assert.match(h, /Счёт № AQ-000001<\/b>\s*11 декабря 2026 г\./);
  assert.match(h, /044525411/);
  assert.match(h, /НДС 22%<\/dt><dd>3\s209,84/);
  assert.match(h, /ОГРНИП 318237500031935/);
  assert.match(h, /хром &lt;b&gt;/);
  assert.match(h, /<img class="mark" src="brand\/amana-mark\.svg"/);
  assert.match(h, /<img src="brand\/amana-wordmark\.svg"/);
  assert.match(h, /print-color-adjust: exact/, 'light sheet background is printed');
});

test('invoice from ИП Плешков: no VAT', () => {
  const h = buildDoc({ kind: 'invoice', seller: pleshkov, lines, no: 'AQ-000002', date: '2026-12-11', opts: {} });
  assert.match(h, /<dt>НДС<\/dt><dd>не облагается/);
  assert.match(h, /НДС не облагается\./);
  assert.match(h, /046015207/);
  assert.doesNotMatch(h, /НДС 22%/);
});

test('quote has no bank block and shows validity date', () => {
  const h = buildDoc({ kind: 'quote', seller: nenashev, lines, no: 3, date: '2026-12-11', validDays: 14, opts: { photos: false } });
  assert.match(h, /<h1>Коммерческое предложение<\/h1>/);
  assert.match(h, /КП № 3<\/b>/);
  assert.match(h, /Действительно до 25 декабря 2026 г\./);
  assert.doesNotMatch(h, /БИК/);
  assert.match(h, /действительно до 25 декабря 2026 г\. Цены/);
  assert.doesNotMatch(h, /<td class="ph">/);
});

test('discount: column, totals and VAT from the discounted sum', () => {
  const h = buildDoc({ kind: 'invoice', seller: nenashev, lines, no: 'AQ-000008', date: '2026-12-11', discount: 10, opts: {} });
  assert.match(h, /Сумма без скидки<\/dt><dd>17\s800,00/);
  assert.match(h, /Скидка 10%<\/dt><dd>−1\s780,00/);
  assert.match(h, /Итого к оплате, ₽<\/dt><dd class="grand">16\s020,00/);
  assert.match(h, /Шестнадцать тысяч двадцать рублей 00 копеек/);
});

test('payment QR: GOST R 56042 string in the invoice, none in the quote', () => {
  const s = paymentString(pleshkov, 17800, 'Оплата по счёту № AQ-000002 | тест');
  assert.strictEqual(s, 'ST00011|Name=ИП Плешков Алексей Александрович|PersonalAcc=40802810626060004475|BankName=ФИЛИАЛ "РОСТОВСКИЙ" АО "АЛЬФА-БАНК"|BIC=046015207|CorrespAcc=30101810500000000207|PayeeINN=233303193866|Purpose=Оплата по счёту № AQ-000002   тест|Sum=1780000');
  assert.match(buildDoc({ kind: 'invoice', seller: nenashev, lines, no: 'AQ-000001', date: '2026-12-11', opts: {} }), /<figure class="qr"><svg/);
  assert.doesNotMatch(buildDoc({ kind: 'quote', seller: nenashev, lines, no: 1, date: '2026-12-11', opts: {} }), /<svg/);
});

test('cp1251 matches the Windows-1251 table', () => {
  const sample = 'Оплата по счёту № 8 «Т» — Ёж';
  assert.strictEqual(new TextDecoder('windows-1251').decode(Uint8Array.from(cp1251(sample))), sample);
});

test('purchase request: purchaser, articles, quantities, pictures; no prices or bank block', () => {
  const h = buildDoc({ kind: 'order', seller: pleshkov, lines, no: 5, date: '2026-12-11', opts: { photos: true, arts: false } });
  assert.match(h, /<h1>Заявка на закупку<\/h1>/);
  assert.match(h, /Заявка № 5<\/b>/);
  assert.match(h, /<h2>Заказчик<\/h2><div><b>ИП Плешков/);
  assert.match(h, /CAN0100/, 'article always shown');
  assert.match(h, /Всего наименований 1, количество 2/);
  assert.doesNotMatch(h, /Цена|БИК|Покупатель|8\s900/);
});

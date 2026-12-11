// 4976.5 -> "Четыре тысячи девятьсот семьдесят шесть рублей 50 копеек"
function rubToWords(amount) {
  const kop = Math.round(amount * 100);
  let rub = Math.floor(kop / 100);
  const ones = [['', 'один', 'два'], ['', 'одна', 'две']];
  const u = ['', '', '', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
  const teens = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
  const tens = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
  const hundreds = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
  const plural = (n, f) => { n %= 100; if (n > 10 && n < 20) return f[2]; n %= 10; return n === 1 ? f[0] : n > 1 && n < 5 ? f[1] : f[2]; };
  const triad = (n, fem) => {
    const w = [hundreds[Math.floor(n / 100)]], t = n % 100;
    if (t >= 10 && t < 20) w.push(teens[t - 10]);
    else { w.push(tens[Math.floor(t / 10)]); const o = t % 10; w.push(o < 3 ? ones[fem ? 1 : 0][o] : u[o]); }
    return w.filter(Boolean).join(' ');
  };
  const scales = [[['', '', ''], 0], [['тысяча', 'тысячи', 'тысяч'], 1], [['миллион', 'миллиона', 'миллионов'], 0], [['миллиард', 'миллиарда', 'миллиардов'], 0]];
  const parts = [];
  for (let i = 0; rub > 0 && i < scales.length; i++, rub = Math.floor(rub / 1000)) {
    const n = rub % 1000;
    if (n) parts.unshift(triad(n, scales[i][1]) + (i ? ' ' + plural(n, scales[i][0]) : ''));
  }
  const r = Math.floor(kop / 100), k = kop % 100;
  const text = (parts.join(' ') || 'ноль') + ' ' + plural(r, ['рубль', 'рубля', 'рублей']) + ' ' + String(k).padStart(2, '0') + ' ' + plural(k, ['копейка', 'копейки', 'копеек']);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const money = n => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const escHtml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ruDate = iso => new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

// Одна страница A4 (794 CSS px = A4 при 96 dpi) в стиле «Boring Studios»: лаймовый лист, огромная марка [AQUEDUTO],
// поля в квадратных скобках, позиции на тонких линиях без рамок, итоги справа, внизу «Оплата» с реквизитами и QR, подвал в 4 колонки.
// kind 'invoice' — «Счёт на оплату» (с банковскими реквизитами), 'quote' — «Коммерческое предложение», 'order' — «Заявка на закупку».
// buyer: { name, inn, kpp, address, phone }; lines: { name, art, qty, unit, price, img }; opts: { photos, arts, toolbar }.
// discount — скидка клиенту в %, на все позиции; НДС, сумма прописью и QR-код считаются от суммы со скидкой.
function buildDoc({ kind = 'invoice', seller, buyer = {}, comment = '', lines, no, date, validDays = 14, discount = 0, opts = {} }) {
  const e = escHtml, quote = kind === 'quote', order = kind === 'order', invoice = !quote && !order; // order — без цен, seller — кто закупает
  const d = Math.min(Math.max(+discount || 0, 0), 99.99);
  const full = (l) => Math.round(l.qty * l.price * 100) / 100;
  const net = (l) => Math.round(l.qty * l.price * (100 - d)) / 100;  // сумма строки со скидкой, до копеек
  const gross = lines.reduce((s, l) => s + full(l), 0);
  const total = Math.round(lines.reduce((s, l) => s + net(l), 0) * 100) / 100;
  const vat = seller.vatRate ? Math.round(total * seller.vatRate / (100 + seller.vatRate) * 100) / 100 : 0;
  const docName = order ? 'Заявка на закупку' : quote ? 'Коммерческое предложение' : 'Счёт на оплату';
  const title = `${docName} № ${e(no)} от ${ruDate(date)}`;
  const until = ruDate((() => { const u = new Date(date + 'T00:00:00'); u.setDate(u.getDate() + (+validDays || 0)); return u.toLocaleDateString('sv'); })());
  const req = seller.kpp ? `ИНН ${e(seller.inn)}, КПП ${e(seller.kpp)}, ОГРН ${e(seller.ogrn)}` : `ИНН ${e(seller.inn)}, ОГРНИП ${e(seller.ogrn)}`;
  const buyerLines = [buyer.name && `<b>${e(buyer.name)}</b>`, [buyer.inn && 'ИНН ' + e(buyer.inn), buyer.kpp && 'КПП ' + e(buyer.kpp)].filter(Boolean).join(', '),
    buyer.address && e(buyer.address), buyer.phone && 'Тел.: ' + e(buyer.phone)].filter(Boolean).join('<br>') || '—';
  const qtyTotal = lines.reduce((s, l) => s + l.qty, 0);
  const art = (l) => (opts.arts || order) && l.art ? `<span class="sub">Артикул ${e(l.art)}</span>` : '';
  const pic = (l) => opts.photos ? `<td class="ph">${l.img ? `<img src="${e(l.img)}" alt="">` : ''}</td>` : '';
  const rows = lines.map((l, i) => `<tr>
    <td class="c">${i + 1}</td>${pic(l)}
    <td><b>${e(l.name)}</b>${art(l)}</td>
    <td class="r">${l.qty}&nbsp;${e(l.unit || 'шт')}</td>${order ? '' : `
    <td class="r">${money(l.price)}</td>${d ? `
    <td class="r">${String(d).replace('.', ',')}%</td>` : ''}
    <td class="r">${money(net(l))}</td>`}</tr>`).join('');
  const purpose = `Оплата по счёту № ${no} от ${ruDate(date)}${seller.vatRate ? `, в том числе НДС ${seller.vatRate}% ${money(vat)} руб.` : ', НДС не облагается.'}`;
  const subject = order ? `Позиций ${lines.length}, всего ${qtyTotal}` : quote ? `Действительно до ${until}` : seller.vatRate ? `НДС ${seller.vatRate}%, включён в цены` : 'НДС не облагается';
  const signer = order ? ['Заказчик', seller.director || seller.short] : seller.director ? ['Руководитель', seller.director] : ['Индивидуальный предприниматель', seller.short];
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=794"><title>${title}</title><style>
  @font-face { font-family: "Inter"; src: url("fonts/inter-cyrillic-wght-normal.woff2") format("woff2"); font-weight: 100 900; unicode-range: U+0400-045F, U+2116; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-latin-ext-wght-normal.woff2") format("woff2"); font-weight: 100 900; unicode-range: U+0100-02FF, U+20A0-20C0; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-latin-wght-normal.woff2") format("woff2"); font-weight: 100 900; unicode-range: U+0000-00FF, U+2000-206F, U+20AC, U+2212; }
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  /* лист печатается целиком лаймовым: цвет фона в PDF включаем явно */
  html { background: #D4F171; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font: 700 8.5pt/1.3 "Inter", Arial, sans-serif; font-feature-settings: "tnum" 1; letter-spacing: -.01em; color: #111; margin: 0; width: 794px; background: #D4F171; }
  .page { min-height: 1123px; padding: 40px 40px 24px; display: flex; flex-direction: column; }
  .brand { font-size: 121px; font-weight: 800; letter-spacing: -.06em; line-height: .85; text-align: center; white-space: nowrap; margin: 0 -6px; }
  .head { display: grid; grid-template-columns: .9fr .9fr 1.4fr; gap: 20px; align-items: end; margin-top: 48px; padding-bottom: 10px; border-bottom: 1px solid #111; }
  .head b { display: block; font-size: 11.5pt; line-height: 1.2; letter-spacing: -.02em; }
  h1 { margin: 0; text-align: right; font-size: ${invoice ? 31 : 22}pt; font-weight: 800; line-height: .95; letter-spacing: -.045em; text-transform: uppercase; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin: 12px 0 6px; font-size: 7.5pt; line-height: 1.35; }
  .parties h2, .terms h2, .sum h2 { font-size: 7.5pt; font-weight: 800; text-transform: uppercase; margin: 0 0 3px; }
  .parties h2::before, .parties h2::after { content: "["; } .parties h2::after { content: "]"; }
  .comment { margin: 8px 0 4px; font-size: 9pt; }
  table.items { width: 100%; border-collapse: collapse; margin-top: 10px; }
  .items th { font-size: 6.5pt; font-weight: 800; text-transform: uppercase; text-align: left; padding: 0 6px 5px; border-bottom: 1px solid #111; }
  .items td { padding: 6px 6px 3px; vertical-align: top; font-size: 8.5pt; line-height: 1.25; }
  .items tr { break-inside: avoid; } .items thead { display: table-header-group; }
  .items .r { text-align: right; white-space: nowrap; } .items th.r { text-align: right; } .items .c { width: 22px; padding-left: 0; }
  .items .sub { display: block; padding-left: 26px; font-size: 7.5pt; margin-top: 2px; }
  /* фото — на белом квадрате, чтобы лаймовый лист не красил товар: фото залиты серым панели (229), 255/229 возвращает белый фон */
  .ph { width: ${quote || order ? 58 : 46}px; padding: 3px 4px 2px 0 !important; } .ph img { width: ${quote || order ? 52 : 40}px; height: ${quote || order ? 52 : 40}px; object-fit: contain; display: block; padding: 2px; border-radius: 4px; background: #fff; filter: brightness(1.1135); }
  .sum { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 26px; break-inside: avoid; }
  .words { font-size: 7.5pt; line-height: 1.35; } .words b { display: block; font-size: 8.5pt; margin-top: 3px; }
  .tot { display: grid; grid-template-columns: 1fr auto; row-gap: 1px; margin: 0; font-size: 8.5pt; text-transform: uppercase; } .tot dt { font-weight: 800; } .tot dt::after { content: ":"; } .tot dd { margin: 0; text-align: right; white-space: nowrap; font-weight: 800; }
  .tot .grand { margin-top: 8px; font-size: 10pt; }
  .fill { flex: 1; min-height: 24px; }
  .bottom { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; padding-top: 12px; border-top: 1px solid #111; break-inside: avoid; }
  .big { display: flex; align-items: flex-start; gap: 10px; }
  .big h2 { margin: 0; font-size: 27pt; font-weight: 800; letter-spacing: -.045em; line-height: .9; text-transform: uppercase; }
  .big small { font-size: 6.5pt; line-height: 1.3; text-transform: uppercase; }
  .pay { display: grid; grid-template-columns: 1fr 100px; gap: 12px; margin-top: 10px; align-items: start; }
  .bank { display: grid; grid-template-columns: auto 1fr; gap: 1px 8px; margin: 0; font-size: 7pt; line-height: 1.3; text-transform: uppercase; }
  .bank dt::before { content: "["; } .bank dd { margin: 0; } .bank dd::after { content: "]"; }
  .qr { margin: 0; text-align: center; } .qr svg { width: 100px; height: 100px; display: block; }
  .qr figcaption { font-size: 6.5pt; font-weight: 800; text-transform: uppercase; margin-top: 3px; }
  .terms { font-size: 6.5pt; line-height: 1.35; font-weight: 600; } .terms ol { margin: 0; padding-left: 12px; } .terms p { margin: 3px 0 0; }
  .sign { display: flex; gap: 10px; align-items: end; margin-top: 18px; font-size: 7.5pt; text-transform: uppercase; break-inside: avoid; }
  .sign i { flex: 0 0 160px; border-bottom: 1px solid #111; height: 12px; }
  .foot { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-top: 14px; padding-top: 6px; border-top: 1px solid #111; font-size: 6pt; line-height: 1.35; text-transform: uppercase; }
  .bar { position: sticky; top: 0; z-index: 1; display: flex; gap: 10px; padding: 14px 40px; background: #111; }
  .bar button { font: 600 17px "Inter", Arial, sans-serif; border: 0; border-radius: 24px; padding: 12px 22px; background: #D4F171; color: #111; }
  .bar button + button { background: #fff; }
  @media print { .bar { display: none; } }
</style></head><body>${opts.toolbar ? `<div class="bar"><button onclick="history.back()">Назад</button><button onclick="print()">Сохранить PDF / Поделиться</button></div>` : ''}
<div class="page">
<div class="brand">[AQUEDUTO]</div>
<div class="head">
  <div><b>[${ruDate(date)}]</b><b>[${e(order ? seller.short : buyer.name || 'Клиент')}]</b></div>
  <div><b>[№ ${e(no)}]</b><b>[${subject}]</b></div>
  <h1>${docName}</h1>
</div>
<div class="parties">
  <section><h2>${order ? 'Заказчик' : 'Поставщик'}</h2><div><b>${e(seller.name)}</b><br>${req}<br>${e(seller.address)}<br>Тел.: ${e(seller.phone)}</div></section>
  ${order ? '' : `<section><h2>${quote ? 'Для' : 'Покупатель'}</h2><div>${buyerLines}</div></section>`}
</div>
${comment ? `<div class="comment">[${e(comment).replace(/\n/g, '<br>')}]</div>` : ''}
<table class="items"><thead><tr><th class="c">№</th>${opts.photos ? '<th></th>' : ''}<th>Наименование</th><th class="r">Кол-во</th>${order ? '' : `<th class="r">Цена, ₽</th>${d ? '<th class="r">Скидка</th>' : ''}<th class="r">Сумма, ₽</th>`}</tr></thead>
<tbody>${rows}</tbody></table>
${order ? `<div class="sum"><div class="words">Всего наименований ${lines.length}, количество ${qtyTotal}</div></div>` : `<div class="sum">
  <div class="words">Всего наименований ${lines.length}, на сумму ${money(total)} руб.<b>${rubToWords(total)}</b></div>
  <dl class="tot">
    ${d ? `<dt>Сумма без скидки</dt><dd>${money(gross)}</dd><dt>Скидка ${String(d).replace('.', ',')}%</dt><dd>−${money(Math.round((gross - total) * 100) / 100)}</dd>` : ''}
    ${seller.vatRate ? `<dt>Сумма без НДС</dt><dd>${money(total - vat)}</dd><dt>НДС ${seller.vatRate}%</dt><dd>${money(vat)}</dd>` : `<dt>НДС</dt><dd>не облагается</dd>`}
    <dt class="grand">${quote ? 'Итого' : 'Итого к оплате'}, ₽</dt><dd class="grand">${money(total)}</dd>
  </dl>
</div>`}
<div class="fill"></div>
${invoice ? `<div class="bottom">
  <div>
    <div class="big"><h2>Оплата</h2><small>[Счёт № ${e(no)}]<br>[от ${ruDate(date)}]</small></div>
    <div class="pay"><dl class="bank">
      <dt>Получатель</dt><dd>${e(seller.name)}</dd>
      <dt>ИНН${seller.kpp ? ' / КПП' : ''}</dt><dd>${e(seller.inn)}${seller.kpp ? ' / ' + e(seller.kpp) : ''}</dd>
      <dt>Р/с</dt><dd>${e(seller.account)}</dd>
      <dt>Банк</dt><dd>${e(seller.bank)}</dd>
      <dt>БИК</dt><dd>${e(seller.bik)}</dd>
      <dt>К/с</dt><dd>${e(seller.ks)}</dd>
    </dl><figure class="qr">${payQr(seller, total, purpose)}<figcaption>Сканируйте QR для оплаты</figcaption></figure></div>
  </div>
  <div class="terms"><h2>Условия:</h2><ol>
    <li>Оплата банковским переводом по реквизитам или по QR-коду в приложении банка.</li>
    <li>Назначение платежа: ${e(purpose)}</li>
    <li>Цены указаны в рублях${seller.vatRate ? `, НДС ${seller.vatRate}% включён` : ''}.</li>
  </ol></div>
</div>` : quote ? `<div class="bottom">
  <div class="big"><h2>Условия</h2><small>[КП № ${e(no)}]<br>[от ${ruDate(date)}]</small></div>
  <div class="terms"><p>Предложение действительно до ${until} Цены указаны в рублях${seller.vatRate ? ' с НДС' : ''}.</p></div>
</div>` : ''}
<div class="sign"><span>[${signer[0]}]</span><i></i><span>[${e(signer[1])}]</span></div>
<div class="foot"><span>[${e(seller.name)}]</span><span>[${e(seller.address)}]</span><span>[${req}]</span><span>[Тел. ${e(seller.phone)}]<br>[aqueduto.ru]</span></div>
</div>
</body></html>`;
}

// Строка платежа по ГОСТ Р 56042-2014. ST00011 — кодировка Windows-1251: русская буква — один байт,
// поэтому QR-код проще и уверенно читается камерой с листа A4; её понимают приложения российских банков.
function paymentString(seller, total, purpose) {
  const clean = (v) => String(v ?? '').replace(/[|\u00a0\u202f]/g, ' ').trim();  // «|» — разделитель полей; неразрывные пробелы из сумм — в обычные
  return ['ST00011', `Name=${clean(seller.name)}`, `PersonalAcc=${clean(seller.account)}`, `BankName=${clean(seller.bank)}`,
    `BIC=${clean(seller.bik)}`, `CorrespAcc=${clean(seller.ks)}`, `PayeeINN=${clean(seller.inn)}`,
    seller.kpp && `KPP=${clean(seller.kpp)}`, `Purpose=${clean(purpose)}`, `Sum=${Math.round(total * 100)}`].filter(Boolean).join('|');
}

function cp1251(s) {
  const extra = { 0x401: 0xA8, 0x451: 0xB8, 0x2116: 0xB9, 0xAB: 0xAB, 0xBB: 0xBB, 0x2014: 0x97, 0x2013: 0x96, 0x2212: 0x2D };
  return Array.from(s, (ch) => {
    const c = ch.codePointAt(0);
    return c < 0x80 ? c : c >= 0x410 && c <= 0x44F ? c - 0x350 : extra[c] ?? 0x3F;  // А–я подряд с 0xC0; прочее — «?»
  });
}

function payQr(seller, total, purpose) {
  const lib = typeof qrcode !== 'undefined' ? qrcode : require('./qrcode.js');
  lib.stringToBytes = cp1251;
  const qr = lib(0, 'M');
  qr.addData(paymentString(seller, total, purpose), 'Byte');
  qr.make();
  return qr.createSvgTag({ cellSize: 3, margin: 6, scalable: true }); // белое поле вокруг — так QR уверенно читают банковские приложения
}

if (typeof module !== 'undefined') module.exports = { rubToWords, buildDoc, paymentString, cp1251 };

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

// Одна страница A4 (794 CSS px = A4 при 96 dpi): светлый лист, знак Amana Group слева, крупный заголовок антиквой справа,
// позиции на тонких линиях, итоги справа, внизу платёжные реквизиты с QR и подпись Amana Group с данными продавца.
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
    <td>${e(l.name)}${art(l)}</td>
    <td class="r">${l.qty}&nbsp;${e(l.unit || 'шт')}</td>${order ? '' : `
    <td class="r">${money(l.price)}</td>${d ? `
    <td class="r">${String(d).replace('.', ',')}%</td>` : ''}
    <td class="r">${money(net(l))}</td>`}</tr>`).join('');
  const purpose = `Оплата по счёту № ${no} от ${ruDate(date)}${seller.vatRate ? `, в том числе НДС ${seller.vatRate}% ${money(vat)} руб.` : ', НДС не облагается.'}`;
  const subject = order ? `Позиций ${lines.length}, всего ${qtyTotal}` : quote ? `Действительно до ${until}` : seller.vatRate ? `НДС ${seller.vatRate}%, включён в цены` : 'НДС не облагается';
  const signer = order ? ['Заказчик', seller.director || seller.short] : seller.director ? ['Руководитель', seller.director] : ['Индивидуальный предприниматель', seller.short];
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=794"><title>${title}</title><style>
  /* Inter — обычные начертания 400/600/700, не вариативный шрифт: его Chromium кладёт в PDF как Type 3, и такой текст не везде выделяется и копируется */
  @font-face { font-family: "Inter"; src: url("fonts/inter-cyrillic-400.woff2") format("woff2"); font-weight: 400; unicode-range: U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-cyrillic-600.woff2") format("woff2"); font-weight: 600; unicode-range: U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-cyrillic-700.woff2") format("woff2"); font-weight: 700; unicode-range: U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-latin-ext-400.woff2") format("woff2"); font-weight: 400; unicode-range: U+0100-02FF, U+20A0-20C4; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-latin-ext-600.woff2") format("woff2"); font-weight: 600; unicode-range: U+0100-02FF, U+20A0-20C4; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-latin-ext-700.woff2") format("woff2"); font-weight: 700; unicode-range: U+0100-02FF, U+20A0-20C4; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-latin-400.woff2") format("woff2"); font-weight: 400; unicode-range: U+0000-00FF, U+2000-206F, U+20AC, U+2212; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-latin-600.woff2") format("woff2"); font-weight: 600; unicode-range: U+0000-00FF, U+2000-206F, U+20AC, U+2212; }
  @font-face { font-family: "Inter"; src: url("fonts/inter-latin-700.woff2") format("woff2"); font-weight: 700; unicode-range: U+0000-00FF, U+2000-206F, U+20AC, U+2212; }
  @font-face { font-family: "Oranienbaum"; src: url("fonts/oranienbaum-cyrillic-400.woff2") format("woff2"); unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116; }
  @font-face { font-family: "Oranienbaum"; src: url("fonts/oranienbaum-latin-400.woff2") format("woff2"); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+2000-206F, U+20AC, U+2122, U+2212; }
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  /* светлый лист печатается целиком: цвет фона в PDF включаем явно */
  html { background: #F4F4EF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font: 400 9pt/1.45 "Inter", Arial, sans-serif; color: #111; margin: 0; width: 794px; background: #F4F4EF; }
  .page { min-height: 1123px; padding: 40px 60px 28px; display: flex; flex-direction: column; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 28px; }
  .mark { width: 84px; height: 84px; flex: none; }
  h1 { margin: 0; max-width: 520px; text-align: right; font: 400 ${invoice ? 60 : 44}px/1 "Oranienbaum", Georgia, serif; letter-spacing: .01em; text-transform: uppercase; }
  h2 { margin: 0 0 4px; font-size: 9pt; font-weight: 700; text-transform: uppercase; } h2::after { content: ":"; }
  .meta { display: grid; grid-template-columns: 1fr auto; gap: 28px; margin-top: 24px; }
  .no { text-align: right; } .no b { display: block; font-size: 13pt; font-weight: 400; margin-bottom: 2px; }
  .comment { margin-top: 14px; }
  table.items { width: 100%; border-collapse: collapse; margin-top: 22px; border-top: 1px solid #111; }
  .items th { font-weight: 600; text-align: left; padding: 8px 6px; border-bottom: 1px solid #111; }
  .items td { padding: 6px 6px; vertical-align: top; line-height: 1.28; border-bottom: 1px solid #111; }
  .items tr { break-inside: avoid; } .items thead { display: table-header-group; }
  .items td.r, .tot dd { font-feature-settings: "tnum" 1; } .items .r { text-align: right; white-space: nowrap; } .items th.r { text-align: right; } .items .c { width: 24px; padding-left: 0; }
  .items .sub { display: block; color: #555; font-size: 7.5pt; margin-top: 1px; }
  /* фото залиты серым панели (229), 255/229 возвращает им белый фон */
  .ph { width: ${quote || order ? 60 : 48}px; padding: 4px 4px 4px 0 !important; } .ph img { width: ${quote || order ? 54 : 42}px; height: ${quote || order ? 54 : 42}px; object-fit: contain; display: block; padding: 2px; border-radius: 4px; background: #fff; filter: brightness(1.1135); }
  .sum { display: grid; grid-template-columns: 1fr 330px; gap: 28px; break-inside: avoid; }
  .words { padding-top: 8px; font-size: 8.5pt; } .words b { display: block; font-weight: 600; margin-top: 2px; }
  .tot { display: grid; grid-template-columns: 1fr auto; margin: 0; padding: 4px 6px 0 0; }
  .tot dt { font-weight: 600; text-align: right; white-space: nowrap; padding: 4px 0; } .tot dd { margin: 0; text-align: right; white-space: nowrap; padding: 4px 0 4px 18px; }
  .tot .grand { font-size: 15pt; line-height: 1.15; padding-top: 10px; border-top: 1px solid #111; margin-top: 4px; } .tot dt.grand { font-weight: 700; }
  .sign { display: flex; justify-content: flex-end; gap: 10px; align-items: end; margin-top: 14px; font-size: 8.5pt; break-inside: avoid; }
  .sign i { flex: 0 0 150px; border-bottom: 1px solid #111; height: 12px; }
  .fill { flex: 1; min-height: 14px; }
  .thanks { margin: 0 0 16px; font-size: 17pt; font-weight: 400; letter-spacing: -.01em; }
  .bottom { display: grid; grid-template-columns: 1fr auto; gap: 28px; align-items: end; break-inside: avoid; }
  .pay { display: flex; gap: 18px; align-items: flex-start; }
  .bank { display: grid; grid-template-columns: auto 1fr; gap: 0 10px; margin: 0; font-size: 8pt; } .bank dd { margin: 0; }
  .purpose { margin: 4px 0 0; font-size: 7.5pt; line-height: 1.35; color: #555; max-width: 360px; }
  .qr { margin: 0; text-align: center; } .qr svg { width: 92px; height: 92px; display: block; }
  .qr figcaption { font-size: 7pt; margin-top: 2px; }
  .biz { text-align: right; font-size: 8pt; max-width: 300px; } .biz img { display: block; width: 230px; height: 18px; margin: 0 0 8px auto; }
  .bar { position: sticky; top: 0; z-index: 1; display: flex; gap: 10px; padding: 14px 40px; background: #111; }
  .bar button { font: 600 17px "Inter", Arial, sans-serif; border: 0; border-radius: 24px; padding: 12px 22px; background: #F4F4EF; color: #111; }
  .bar button + button { background: #fff; }
  @media print { .bar { display: none; } }
</style></head><body>${opts.toolbar ? `<div class="bar"><button onclick="history.back()">Назад</button><button onclick="print()">Сохранить PDF / Поделиться</button></div>` : ''}
<div class="page">
<div class="top"><img class="mark" src="brand/amana-mark.svg" alt="Amana Group"><h1>${docName}</h1></div>
<div class="meta">
  <section><h2>${order ? 'Заказчик' : quote ? 'Для' : 'Покупатель'}</h2><div>${order ? `<b>${e(seller.name)}</b><br>${req}<br>${e(seller.address)}<br>Тел.: ${e(seller.phone)}` : buyerLines}</div></section>
  <div class="no"><b>${order ? 'Заявка' : quote ? 'КП' : 'Счёт'} № ${e(no)}</b>
    ${ruDate(date)}<br>${subject}</div>
</div>
${comment ? `<div class="comment">${e(comment).replace(/\n/g, '<br>')}</div>` : ''}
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
<div class="sign"><span>${signer[0]}</span><i></i><span>${e(signer[1])}</span></div>
<div class="fill"></div>
${order ? '' : `<p class="thanks">${quote ? 'Будем рады сотрудничеству!' : 'Спасибо за заказ!'}</p>`}
<div class="bottom">
  ${invoice ? `<div><h2>Платёжные реквизиты</h2><div class="pay"><div><dl class="bank">
      <dt>Получатель</dt><dd>${e(seller.name)}</dd>
      <dt>ИНН${seller.kpp ? ' / КПП' : ''}</dt><dd>${e(seller.inn)}${seller.kpp ? ' / ' + e(seller.kpp) : ''}</dd>
      <dt>Р/с</dt><dd>${e(seller.account)}</dd>
      <dt>Банк</dt><dd>${e(seller.bank)}</dd>
      <dt>БИК</dt><dd>${e(seller.bik)}</dd>
      <dt>К/с</dt><dd>${e(seller.ks)}</dd>
    </dl><p class="purpose">Назначение платежа: ${e(purpose)}</p></div>
    <figure class="qr">${payQr(seller, total, purpose)}<figcaption>QR для оплаты</figcaption></figure></div></div>`
  : quote ? `<div><h2>Условия</h2><p class="purpose">Предложение действительно до ${until} Цены указаны в рублях${seller.vatRate ? ' с НДС' : ''}.</p></div>` : '<div></div>'}
  <div class="biz"><img src="brand/amana-wordmark.svg" alt="Amana Group">${e(seller.name)}<br>${req}<br>${e(seller.address)}<br>Тел. ${e(seller.phone)} · amanagroup.org</div>
</div>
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

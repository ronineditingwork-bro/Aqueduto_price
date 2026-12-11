// Browser check of www/: node tests/check.cjs (needs Playwright with Chromium)
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const os = require('os');
const url = require('url').pathToFileURL(path.join(__dirname, '..', 'www', 'index.html')).href;
const shot = (name) => path.join(os.tmpdir(), `aqueduto-${name}.png`);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 412, height: 915 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('https://raw.githubusercontent.com/**', (r) => r.abort()); // проверяем на остатках из www/, без сети
  await p.goto(url);

  // главный экран: разделы — панели во весь экран, по одной на лист прайса; часы внизу
  assert.equal(await p.locator('.hero').count(), 0, 'на главной нет товара-витрины');
  assert.ok(await p.isVisible('#clock'), 'clock on the home screen');
  await p.waitForFunction(() => /\d\d:\d\d:\d\d/.test(document.getElementById('clock').textContent));
  const sheets = await p.evaluate(() => window.PRICE.sheets.length);
  assert.equal(sheets, 9);
  assert.equal(await p.locator('.sheet').count(), sheets);
  assert.ok(!(await p.isVisible('#back')), 'no back button on the home screen');
  assert.ok(!(await p.isVisible('#head')), 'no search field until the search button is pressed');
  await p.screenshot({ path: shot('home') });
  // поиск с главного экрана — кнопкой в шапке
  await p.click('#find');
  await p.fill('#q', 'OVO0140');
  assert.deepEqual(await p.locator('.tile a[data-sku]').evaluateAll((a) => a.map((x) => x.dataset.sku)), ['OVO0140']);
  await p.fill('#q', '');

  // данные: у каждой позиции артикул; цены — числа (кроме позиций «Цена по запросу»)
  const data = await p.evaluate(() => {
    const items = window.PRICE.sheets.flatMap((s) => s.groups.flatMap((g) => g.items));
    return { n: items.length, noPrice: items.filter((i) => i.rub == null).map((i) => i.sku), skus: new Set(items.map((i) => i.sku)).size };
  });
  assert.equal(data.n, data.skus, 'unique articles');
  assert.ok(data.n > 500 && data.noPrice.length < 5, JSON.stringify(data.noPrice));

  // раздел «Смесители»: цвета одной модели — одна плитка
  const mix = await p.evaluate(() => window.PRICE.sheets.findIndex((s) => s.name === 'Смесители'));
  await p.click(`a[href="#s=${mix}"]`);
  await p.waitForSelector('.tile');
  const models = await p.evaluate((n) => new Set(window.PRICE.sheets[n].groups.flatMap((g) => g.items).map((i) => i.model || i.sku)).size, mix);
  assert.equal(await p.locator('.tile').count(), models, 'one tile per model');
  assert.ok(await p.locator('.tile a[data-sku="CAN0145"]').count() === 0, 'colour variants are not separate tiles');
  assert.match(await p.textContent('.tile:has(a[data-sku="CAN0100"])'), /3 цвета/);
  assert.ok(await p.isVisible('#back'), 'back button inside a section');
  // фильтр по цвету: на плитках только позиции выбранного цвета
  await p.click('#colors [data-color="Шлифованное золото"]');
  await p.waitForSelector('#colors [data-color="Шлифованное золото"][aria-pressed="true"]');
  const gold = await p.locator('.tile a[data-sku]').evaluateAll((a) => a.map((x) => x.dataset.sku));
  assert.ok(gold.length > 5 && gold.every((s) => s.endsWith('50')), 'gold filter: ' + gold);
  // «В наличии»
  await p.click('#colors [data-color=""]');
  await p.waitForSelector('#colors [data-color=""][aria-pressed="true"]');
  await p.check('#in-stock');
  const inStock = await p.evaluate((n) => new Set(window.PRICE.sheets[n].groups.flatMap((g) => g.items).filter((i) => window.STOCK.stores[0].items[i.sku] > 0).map((i) => i.model || i.sku)).size, mix);
  assert.equal(await p.locator('.tile').count(), inStock);
  await p.uncheck('#in-stock');
  await p.screenshot({ path: shot('section') });

  // поиск идёт по всем разделам и находит конкретный цвет
  await p.fill('#q', 'OVO0140');
  assert.deepEqual(await p.locator('.tile a[data-sku]').evaluateAll((a) => a.map((x) => x.dataset.sku)), ['OVO0140']);
  await p.fill('#q', 'хром');
  assert.ok((await p.locator('#list h2').allTextContents()).length > 2, 'search covers several sections');
  await p.fill('#q', '');

  // «Скоро» — размытое фото с замком, как закрытые товары на madeafterwork
  const soonSheet = await p.evaluate(() => window.PRICE.sheets.findIndex((s) => s.groups.some((g) => g.items.some((i) => /скоро/i.test(i.status || '')))));
  await p.goto(url + '#s=' + soonSheet);
  await p.waitForSelector('.tile.locked .lock');
  await p.goto(url + '#s=' + mix);
  await p.waitForSelector('.tile');

  // карточка: фото и чертёж, выбор цвета меняет артикул и цену, «Назад» ведёт в раздел
  await p.click('a[data-sku="CAN0100"]');
  await p.waitForSelector('#card h1');
  assert.ok(!(await p.isVisible('#catalog')));
  assert.ok(await p.locator('#gal img').count() >= 2, 'photo and drawing');
  assert.equal(await p.locator('#card [data-variant]').count(), 3);
  assert.match(await p.textContent('#card .bigprice'), /8\s900\s₽/);
  await p.click('#card [data-variant="CAN0150"]');
  await p.waitForSelector('#card [data-variant="CAN0150"][aria-pressed="true"]');
  assert.match(await p.evaluate(() => location.hash), /CAN0150/);
  assert.match(await p.textContent('#card .sku-line'), /CAN0150/);
  assert.match(await p.textContent('#cname'), /Шлифованное золото/);
  const goldPrice = await p.evaluate(() => window.PRICE.sheets.flatMap((s) => s.groups.flatMap((g) => g.items)).find((i) => i.sku === 'CAN0150').rub);
  await p.fill('#addQty', '2'); await p.click('#addBtn');
  assert.equal(await p.textContent('#card-qty'), 'В корзине 2 шт');
  await p.screenshot({ path: shot('card'), fullPage: true });
  await p.click('#back');
  await p.waitForSelector('#catalog', { state: 'visible' });
  assert.ok(await p.isVisible('.tile'), 'back from a card returns to its section');

  // интерьерные снимки с aqueduto.ru — отдельным блоком под карточкой
  await p.goto(url + '#p=OVO0110');
  await p.waitForSelector('#card .inter img');
  assert.ok(!(await p.locator('#gal img[src*="-int"]').count()), 'interiors are not in the gallery');

  // комплект: состав со ссылками на позиции
  await p.goto(url + '#p=AQDS599T');
  await p.waitForSelector('#card .kit');
  assert.equal(await p.locator('#card .kit a[href^="#p="]').count(), 3);
  await p.click('#addBtn');

  await p.click('#cart-top');
  await p.waitForSelector('#cart', { state: 'visible' });
  const kit = await p.evaluate(() => window.PRICE.sheets[0].groups[0].items.find((i) => i.sku === 'AQDS599T').rub);
  const total = 2 * goldPrice + kit;
  assert.equal((await p.textContent('.summary .tot b')).replace(/\s/g, ''), total.toLocaleString('ru-RU', { minimumFractionDigits: 2 }).replace(/\s/g, '') + '₽');
  await p.click('[data-inc="CAN0150"]'); await p.click('[data-dec="CAN0150"]');
  assert.equal(await p.inputValue('[data-qty="CAN0150"]'), '2', 'steppers');
  await p.reload();
  assert.equal(await p.locator('#cart .line').count(), 2, 'cart survives reload');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal scroll');
  await p.screenshot({ path: shot('cart') });

  // КП от ИП Ненашева: НДС 22%, фото у каждой позиции
  await p.click('[data-go="doc/quote"]');
  await p.waitForSelector('#doc #seller');
  const sellers = await p.locator('#seller option').allTextContents();
  assert.deepEqual(sellers, ['ИП Ненашев М. В., НДС 22%', 'ИП Плешков А. А., без НДС']);
  await p.fill('#b_name', 'ООО «Клиент»');
  await p.screenshot({ path: shot('doc-form'), fullPage: true });
  await p.click('#pdfBtn');
  await p.waitForURL(/doc\.html$/); await p.waitForSelector('h1');
  const doc = await p.textContent('body');
  assert.match(doc, /Коммерческое предложение/);
  assert.match(doc, /КП № 1(?!\d)/);
  assert.match(doc, /ИНН 231293175004, ОГРНИП 318237500031935/);
  assert.match(doc, /Для\s*ООО «Клиент»/);
  assert.match(doc, /НДС 22%/);
  const pics = await p.evaluate(() => [...document.querySelectorAll('td.ph img')].map((i) => i.complete && i.naturalWidth > 0));
  assert.deepEqual(pics, [true, true], 'a picture for every line');
  const brand = await p.evaluate(async () => { await document.fonts.ready;
    return [...document.querySelectorAll('img.mark, .biz img')].map((i) => i.complete && i.naturalWidth > 0).concat(document.fonts.check('40px Oranienbaum', 'СЧЁТ')); });
  assert.deepEqual(brand, [true, true, true], 'Amana mark, wordmark and the title font are loaded');
  await p.screenshot({ path: shot('quote'), fullPage: true });

  // счёт от ИП Плешкова: номер AQ-000001, без НДС, реквизиты Альфа-Банка, QR
  await p.goto(url + '#doc/invoice');
  await p.waitForSelector('#doc #seller');
  assert.equal(await p.inputValue('#docNo'), 'AQ-000001');
  await p.selectOption('#seller', { label: 'ИП Плешков А. А., без НДС' });
  await p.click('#pdfBtn');
  await p.waitForURL(/doc\.html$/); await p.waitForSelector('h1');
  const inv = await p.textContent('body');
  assert.match(inv, /Счёт на оплату/);
  assert.match(inv, /Счёт № AQ-000001/);
  assert.match(inv, /046015207/);
  assert.match(inv, /НДСне облагается/);
  assert.ok(await p.isVisible('figure.qr svg'), 'invoice: payment QR code');
  await p.screenshot({ path: shot('invoice'), fullPage: true });
  await p.goto(url + '#doc/invoice');
  await p.waitForSelector('#doc h1:has-text("Счёт на оплату")');
  assert.equal(await p.inputValue('#docNo'), 'AQ-000002', 'phone counter moves on');

  // заявка на закупку: кто закупает — те же два ИП, без цен
  await p.goto(url + '#doc/order');
  await p.waitForSelector('#doc h1:has-text("Заявка на закупку")');
  assert.ok(!(await p.isVisible('#discount')) && !(await p.isVisible('#b_name')), 'order form: no discount, no client');
  assert.deepEqual(await p.locator('#seller option').allTextContents(), ['ИП Ненашев М. В.', 'ИП Плешков А. А.']);
  await p.click('#pdfBtn');
  await p.waitForURL(/doc\.html$/); await p.waitForSelector('h1');
  assert.doesNotMatch(await p.textContent('body'), /Цена/);

  // Z Fold 7 разложен: каталог и карточка рядом, складывание возвращает один экран
  await p.setViewportSize({ width: 884, height: 1000 });
  await p.goto(url + '#p=OVOT2140');
  await p.waitForSelector('#card h1');
  assert.ok(await p.isVisible('#catalog') && await p.isVisible('#card') && !(await p.isVisible('#cart')), 'unfolded: list + card');
  assert.ok(await p.isVisible('.tile'), 'unfolded: the card\'s section on the left');
  assert.equal(await p.locator('#card [data-variant]').count(), 10);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'unfolded: no horizontal scroll');
  await p.screenshot({ path: shot('fold-open') });
  await p.click('#cart-top');
  await p.waitForSelector('#cart', { state: 'visible' });
  assert.ok(await p.isVisible('#catalog'), 'unfolded: list stays next to cart');
  await p.screenshot({ path: shot('fold-cart') });
  await p.setViewportSize({ width: 412, height: 915 }); // сложили: внешний экран
  await p.waitForFunction(() => document.getElementById('catalog').hidden);

  // все фото и образцы цветов открываются
  const broken = await p.evaluate(async () => {
    const srcs = [...Object.values(window.CATALOG).flatMap((c) => c.images), ...window.PRICE.colors.map((c) => c.swatch).filter(Boolean), 'logo.png', 'mark.png'];
    const bad = [];
    await Promise.all(srcs.map((s) => new Promise((ok) => { const i = new Image(); i.onload = ok; i.onerror = () => { bad.push(s); ok(); }; i.src = s; })));
    return bad;
  });
  assert.deepEqual(broken, []);
  assert.deepEqual(errs, []);
  console.log('OK, screenshots in', os.tmpdir());
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

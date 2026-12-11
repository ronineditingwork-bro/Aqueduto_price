const SHEETS = window.PRICE.sheets; // листы прайса Aqueduto: комплекты, унитазы, рамы и кнопки, раковины, смесители, души, аксессуары, кухня
const COLORS = Object.fromEntries((window.PRICE.colors || []).map((c) => [c.name, c])); // палитра: код (2 последние цифры артикула) → цвет
const CATALOG = window.CATALOG || {};
let STORES = window.STOCK?.stores || [];
const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const rub2 = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DOCS = { quote: "Коммерческое предложение", invoice: "Счёт на оплату", order: "Заявка на закупку" };
const SHORT = { quote: "КП", invoice: "Счёт", order: "Заявка" };
const aq = (n) => "AQ-" + String(n).padStart(6, "0"); // номер счёта AQ-000001: буквы AQ — заказы из приложения Aqueduto
// общий счётчик номеров для всех телефонов — веб-приложение Google Apps Script (scripts/aq_counter.gs);
// пусто — номер ведёт каждый телефон сам
const AQ_URL = "";

for (const [si, s] of SHEETS.entries()) for (const g of s.groups) for (const i of g.items) { i.sheet = si; i.group = g.name; }
const bySku = new Map(SHEETS.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => [i.sku, i]))));
// цвета одной модели — одна карточка: модель = артикул без кода цвета, в пределах листа
const mkey = (i) => i.model ? `${i.sheet}|${i.model}` : i.sku;
const MODELS = new Map();
for (const i of bySku.values()) MODELS.has(mkey(i)) ? MODELS.get(mkey(i)).push(i) : MODELS.set(mkey(i), [i]);
const variants = (i) => MODELS.get(mkey(i));
const collapse = (items) => [...new Map(items.map((i) => [mkey(i), i]).reverse()).values()].reverse(); // первая подходящая позиция каждой модели

// «AQD ОВО Торнадо / OVO Tornado Унитаз…» → «OVO Tornado Унитаз…»: русская транскрипция названия коллекции не нужна на экране
const short = (s) => { const t = s.replace(/^AQD\s+/, "").replace(/(^|[:,]\s*)[А-ЯЁ][А-ЯЁа-яё.\- ]*?\s\/\s(?=[A-Z])/g, "$1"); return t.charAt(0).toUpperCase() + t.slice(1); };
const swatch = (c) => COLORS[c]?.swatch ? `background-image:url(${COLORS[c].swatch})` : "";

// номер счёта: от общего счётчика (он же пишет счёт в журнал), без сети или без счётчика — со счётчика телефона
async function aqNumber(typed, info) {
  if (AQ_URL) {
    try {
      const r = await fetch(AQ_URL + "?" + new URLSearchParams({ ...info, no: typed }), { cache: "no-store" });
      const { no } = await r.json();
      if (/^AQ-\d{6,}$/.test(no)) return no;
    } catch {}
    toast("Нет связи с общим счётчиком — номер взят с телефона");
  }
  return typed || aq(store.get("no:aq", 1));
}

// копирование: в Android через приложение (надёжнее, чем буфер обмена WebView), в браузере — стандартно
function copyText(t) {
  if (window.Android?.copy) window.Android.copy(t);
  else navigator.clipboard?.writeText(t);
  toast("Скопировано: " + (t.length > 40 ? t.slice(0, 38) + "…" : t));
}
const ICON = {
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11"/><path d="M15.5 8.5v-4h-11v11h4"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
};

const stock = (sku) => STORES.reduce((n, s) => n + (s.items[sku] || 0), 0);
const img = (sku) => CATALOG[sku]?.images[0] || "";
const pic = (src, alt = "", lazy = true) => src ? `<img src="${esc(src)}" alt="${esc(alt)}" decoding="async"${lazy ? ' loading="lazy"' : ""}>` : '<span class="noimg"></span>';
const isInterior = (src) => /-int\d+\.webp$/.test(src); // интерьерные снимки с aqueduto.ru — отдельным блоком, не в галерее
const isDrawing = (src) => /-(d|scheme\d*)\.webp$/.test(src);
const soon = (i) => /скоро/i.test(i.status || "");
const priceOf = (i) => i.rub == null ? "Цена по запросу" : `${fmt.format(i.rub)} ₽`;

// localStorage может быть недоступен (приватный режим) — тогда приложение просто ничего не запоминает
const store = {
  get(k, d) { try { const v = localStorage.getItem("aqueduto-" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("aqueduto-" + k, JSON.stringify(v)); } catch {} },
};

let cart = store.get("cart", {});
for (const sku of Object.keys(cart)) if (bySku.get(sku)?.rub == null) delete cart[sku]; // позиция ушла из нового прайса или осталась без цены
let color = ""; // фильтр по цвету внутри раздела
let finding = false; // поиск открыт кнопкой в шапке главного экрана
let section = "", activeSheet; // группа внутри раздела и сам раздел (null — главный экран); undefined — ещё не нарисовано
const plural = (n, f) => { const t = n % 100, o = n % 10; return f[t > 10 && t < 20 ? 2 : o === 1 ? 0 : o > 1 && o < 5 ? 1 : 2]; };

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.classList.add("on");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("on"), 2600);
}

function save() {
  store.set("cart", cart);
  const n = Object.keys(cart).length;
  $("badge").hidden = !n; $("badge").textContent = n;
}

function add(sku, n = 1) {
  const i = bySku.get(sku);
  if (i.rub == null) return toast("У этой позиции нет цены в прайсе — уточните у поставщика");
  cart[sku] = (cart[sku] || 0) + n;
  save();
  $("badge").classList.remove("bump"); void $("badge").offsetWidth; $("badge").classList.add("bump");
  const name = short(i.name);
  toast(`Добавлено: ${name.length > 42 ? name.slice(0, 40) + "…" : name}. В корзине ${cart[sku]} ${i.unit}`);
}

function stockLine(sku) {
  if (!STORES.length) return "";
  const n = stock(sku);
  return `<span class="stock${n > 0 ? " y" : ""}">${n > 0 ? `${STORES[0].name} ${fmt.format(n)}` : "Нет на складе"}</span>`;
}

// ---------- каталог: главный экран — витрина и разделы, внутри раздела — модели по группам ----------
function tile(i) {
  const vs = variants(i), many = vs.length > 1, noPrice = i.rub == null, locked = noPrice || soon(i);
  const dots = many ? `<span class="swatches">${vs.slice(0, 7).map((v) => `<i style="${swatch(v.color)}" title="${esc(v.color)}"></i>`).join("")}${vs.length > 7 ? `<small>+${vs.length - 7}</small>` : ""}</span>` : "";
  // у модели в нескольких цветах кнопка ведёт к выбору цвета, если цвет не выбран фильтром
  const btn = noPrice ? `<button type="button" class="pill add" disabled>Цена по запросу</button>`
    : many && !color ? `<button type="button" class="pill add" data-go="p=${esc(encodeURIComponent(i.sku))}">${vs.length} ${plural(vs.length, ["цвет", "цвета", "цветов"])}</button>`
    : `<button type="button" class="pill add" data-add="${esc(i.sku)}" aria-label="В корзину: ${esc(short(i.name))}">В корзину</button>`;
  // «Скоро» и позиции без цены — размытое фото с замком, как закрытые товары на madeafterwork
  return `
    <article class="tile box${locked ? " locked" : ""}">
      <a href="#p=${encodeURIComponent(i.sku)}" data-sku="${esc(i.sku)}">
        ${/ПРОМО/i.test(i.status || "") ? '<span class="tag dotted">Промо</span>' : ""}
        <div class="ph">${pic(img(i.sku))}${locked ? `<span class="lock">${ICON.lock}${noPrice ? "По запросу" : "Скоро"}</span>` : ""}</div>
        <span class="name">${esc(short(many && !color ? i.base : i.name))}</span>
        <span class="sku">${esc(i.sku)}</span>
        ${dots}
        <span class="price num">${priceOf(i)}</span>
        ${stockLine(i.sku)}
      </a>
      ${btn}
    </article>`;
}

function renderTabs() {
  const sheet = SHEETS[activeSheet];
  const tabs = sheet && sheet.groups.length > 1 ? [["", "Все"], ...sheet.groups.map((g) => [g.name, g.name])] : [];
  $("tabs").innerHTML = tabs.map(([v, l]) => `<button type="button" role="tab" data-tab="${esc(v)}" aria-selected="${v === section}">${esc(l)}</button>`).join("");
  // цвета — те, что есть в выбранной группе, самые частые первыми
  const n = {};
  for (const g of sheet?.groups || []) if (!section || g.name === section) for (const i of g.items) if (i.color) n[i.color] = (n[i.color] || 0) + 1;
  const colors = Object.keys(n).sort((a, b) => n[b] - n[a]);
  if (color && !n[color]) color = ""; // в другой группе такого цвета нет — показываем все
  $("colors").innerHTML = colors.length > 1 ? [["", "Все цвета"], ...colors.map((c) => [c, c])].map(([v, l]) =>
    `<button type="button" data-color="${esc(v)}" aria-pressed="${v === color}">${v ? `<i class="sw" style="${swatch(v)}"></i>` : ""}${esc(l)}</button>`).join("") : "";
}

function renderHome() {
  const all = SHEETS.flatMap((s) => s.groups.flatMap((g) => g.items));
  const date = STORES[0]?.date, models = collapse(all).length;
  // каждый раздел — панель во весь экран с крупным товаром; обложка — первое фото с сайта, иначе из прайса
  $("list").innerHTML = `
    <div class="sheets">${SHEETS.map((s, n) => {
      const items = s.groups.flatMap((g) => g.items).filter((i) => !soon(i));
      const cover = items.map((i) => img(i.sku)).find((x) => x.startsWith("img/site/")) || items.map((i) => img(i.sku)).find(Boolean);
      const m = collapse(s.groups.flatMap((g) => g.items)).length;
      return `<a class="sheet box" href="#s=${n}">
        <div class="ph">${pic(cover, "", n > 0)}</div>
        <b>${esc(s.name)}</b>
        <small>${m} ${plural(m, ["модель", "модели", "моделей"])}</small>
        <span class="pill dotted">Открыть ${ICON.arrow}</span>
      </a>`;
    }).join("")}</div>
    <div class="outro box">
      <p>Соберите коммерческое предложение или счёт из корзины.</p>
      <a class="pill" href="#cart">Корзина</a>
      <div class="foot"><a href="https://www.aqueduto.ru" target="_blank" rel="noopener">aqueduto.ru</a><span class="num">${models} ${plural(models, ["модель", "модели", "моделей"])}, ${all.length} ${plural(all.length, ["артикул", "артикула", "артикулов"])}</span><span>Цены РРЦ с НДС${date ? ` · остатки на ${esc(date)}` : ""}</span><span>© 2026 Aqueduto</span></div>
    </div>`;
}

function tick() { const c = $("clock"); if (c) c.textContent = new Date().toLocaleTimeString("ru-RU"); }
setInterval(tick, 1000); tick();

const RESULTS = 120; // shortcut: поиск показывает первые 120 моделей; если станет мало — добавить «Показать ещё»
function renderList() {
  const words = $("q").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const onlyStock = $("in-stock").checked;
  const sheet = SHEETS[activeSheet];
  const searching = words.length > 0;
  $("head").hidden = !sheet && !searching && !finding;
  $("ptitle").textContent = sheet && !searching ? sheet.name : "Поиск";
  $("filterline").hidden = !sheet && !searching;
  $("tabs").hidden = !sheet || searching || !$("tabs").innerHTML;
  $("colors").hidden = !sheet || searching || !$("colors").innerHTML;
  $("meta").textContent = STORES[0] ? `Остатки на ${STORES[0].date}` : "";
  if (!sheet && !searching) return renderHome();
  const hay = (i) => `${i.name} ${i.sku} ${i.color || ""}`.toLowerCase();
  const ok = (i) => (!onlyStock || stock(i.sku) > 0) && (searching || !color || i.color === color) && words.every((w) => hay(i).includes(w));
  let html = "", shown = 0;
  if (searching) {
    for (const s of SHEETS) {
      const items = collapse(s.groups.flatMap((g) => g.items).filter(ok)).slice(0, RESULTS - shown);
      if (items.length) html += `<h2>${esc(s.name)}</h2><div class="grid">${items.map(tile).join("")}</div>`;
      shown += items.length;
      if (shown >= RESULTS) { html += `<p class="note more">Показаны первые ${RESULTS} моделей. Уточните запрос.</p>`; break; }
    }
  } else {
    for (const g of sheet.groups.filter((g) => !section || g.name === section)) {
      const items = collapse(g.items.filter(ok));
      if (!items.length) continue;
      if (sheet.groups.length > 1) html += `<h2>${esc(g.name)}</h2>`;
      // подгруппы — коллекции, заголовком над своими моделями
      let open = false, last = null;
      for (const i of items) {
        if (i.sub !== last) { html += `${open ? "</div>" : ""}${i.sub ? `<h3>${esc(i.sub)}</h3>` : ""}<div class="grid">`; open = true; last = i.sub; }
        html += tile(i);
      }
      html += "</div>";
    }
  }
  $("list").innerHTML = html || `<div class="empty">Ничего не найдено. Проверьте артикул${onlyStock ? " или выключите «В наличии»" : ""}.</div>`;
}

// ---------- карточка товара: все цвета модели в одной карточке ----------
function renderCard(sku) {
  const i = bySku.get(sku);
  if (!i) return false;
  const c = { images: [], text: "", specs: [], ...CATALOG[sku] };
  const vs = variants(i), locked = i.rub == null, n = stock(sku);
  const shots = c.images.filter((x) => !isInterior(x)), inter = c.images.filter(isInterior);
  const slides = shots.length ? shots.map((src, k) => `<div class="ph">${pic(src, isDrawing(src) ? "Чертёж" : short(i.name), k > 0)}</div>`).join("") : '<div class="ph"><span class="noimg"></span></div>';
  const feats = c.text ? c.text.split("\n").filter(Boolean) : [];
  const badge = (i.sub || "").split(" / ").pop() || i.group; // коллекция латиницей: «ОВО / OVO» → OVO
  $("card").innerHTML = `
    <div class="gallery" id="gal">${slides}</div>
    <div class="dots" id="gdots"></div>
    <div class="intro">
      <span class="badgeline">${esc(badge)}</span>
      <h1 class="title">${esc(short(vs.length > 1 ? i.base : i.name))}</h1>
      <p class="bigprice num">${priceOf(i)}${locked ? "" : `<small>за ${esc(i.unit)}, РРЦ с НДС</small>`}</p>
      <p class="sku-line"><a href="#s=${i.sheet}">${esc(SHEETS[i.sheet].name)}</a> · ${esc(i.group)} · Артикул ${esc(i.sku)}</p>
      ${vs.length > 1 ? `<div class="picker"><p>Цвет: <span id="cname">${esc(i.color)}</span></p><div>${vs.map((v) =>
        `<button type="button" data-variant="${esc(v.sku)}" aria-pressed="${v === i}" aria-label="${esc(v.color)}" title="${esc(v.color)}"><span class="sw" style="${swatch(v.color)}"></span></button>`).join("")}</div></div>`
        : i.color ? `<div class="picker"><p>Цвет: <span>${esc(i.color)}</span></p></div>` : ""}
      ${i.status ? `<p class="promo${/ПРОМО/i.test(i.status) ? " dotted" : ""}">${esc(i.status)}</p>` : ""}
      ${STORES.length ? `<p class="wh"><span class="stock${n > 0 ? " y" : ""}">${esc(STORES[0].name)}: ${n > 0 ? `${fmt.format(n)} ${esc(i.unit)}` : "нет"}</span><small>на ${esc(STORES[0].date)}</small></p>` : ""}
      <p class="copies"><button type="button" class="pill" data-copy="${esc(i.sku)}">${ICON.copy}Артикул</button><button type="button" class="pill" data-copy="${esc(i.name)}">${ICON.copy}Название</button></p>
    </div>
    <div class="buy">
      <span class="stepper"><button type="button" data-step="-1" aria-label="Меньше">−</button><input id="addQty" type="number" inputmode="numeric" min="1" value="1" aria-label="Количество, ${esc(i.unit)}"><button type="button" data-step="1" aria-label="Больше">+</button></span>
      <button type="button" class="btn dark" id="addBtn" ${locked ? "disabled" : ""}>В корзину</button>
    </div>
    <p class="incart" id="card-qty">${cart[sku] ? `В корзине ${cart[sku]} ${esc(i.unit)}` : ""}</p>
    ${inter.length ? `<div class="panel"><h3>В интерьере</h3><div class="inter">${inter.map((src) => `<img src="${esc(src)}" alt="${esc(short(i.name))} в интерьере" loading="lazy" decoding="async">`).join("")}</div></div>` : ""}
    ${c.kit ? `<div class="panel"><h3>Состав комплекта</h3><ul class="kit">${c.kit.map((s) => { const k = bySku.get(s); return k
      ? `<li><a href="#p=${encodeURIComponent(s)}"><span class="ph">${pic(img(s))}</span><span>${esc(short(k.name))}<small>${esc(s)}</small></span><span class="num">${priceOf(k)}</span></a></li>`
      : `<li><a><span class="ph"></span><span>${esc(s)}<small>нет в прайсе</small></span><span></span></a></li>`; }).join("")}</ul></div>` : ""}
    ${c.specs.length ? `<div class="panel"><h3>Характеристики</h3><dl class="specs">${c.specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></div>` : ""}
    ${feats.length ? `<div class="panel"><h3>Особенности</h3><ul class="feats">${feats.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div>` : ""}`;
  const q = $("addQty");
  $("card").querySelectorAll("[data-step]").forEach((b) => b.onclick = () => { q.value = Math.max(1, (parseInt(q.value) || 1) + +b.dataset.step); });
  $("addBtn").onclick = () => {
    add(sku, Math.max(1, parseInt(q.value) || 1));
    $("card-qty").textContent = `В корзине ${cart[sku]} ${i.unit}`;
  };
  // смена цвета — та же карточка с другим артикулом; «Назад» по-прежнему ведёт в раздел
  $("card").querySelectorAll("[data-variant]").forEach((b) => b.onclick = () => {
    const v = b.dataset.variant;
    if (v === sku) return;
    history.replaceState(null, "", "#p=" + encodeURIComponent(v));
    trail[trail.length - 1] = location.hash;
    current = { view: "card", sku: v };
    const swap = () => { const y = $("card").scrollTop, wy = scrollY; renderCard(v); $("card").scrollTop = y; scrollTo(0, wy); };
    document.startViewTransition && !calm.matches ? document.startViewTransition(swap) : swap();
  });
  $("gal").onscroll = dots;
  dots();
  return true;
}

function dots() {
  const g = $("gal");
  if (!g) return;
  const n = g.children.length, cur = Math.round(g.scrollLeft / (g.clientWidth || 1));
  if ($("gdots").firstChild && dots.at === cur) return; // при прокрутке перерисовываем, только когда сменился кадр
  dots.at = cur;
  $("gdots").innerHTML = n > 1 ? `<span>${Array.from({ length: n }, (_, k) => `<i class="${k === cur ? "on" : ""}"></i>`).join("")}</span>` : "";
}

// ---------- корзина ----------
const cartLines = () => Object.entries(cart).map(([sku, n]) => ({ ...bySku.get(sku), qty: n }));
// сумма по каждой строке округляется до копеек, как в счёте
const cartTotal = () => cartLines().reduce((t, r) => t + Math.round(r.rub * r.qty * 100) / 100, 0);

function renderCart() {
  const rows = cartLines();
  if (!rows.length) {
    $("cart").innerHTML = `<div class="panel empty">Корзина пуста. Добавьте товары из каталога, и из них можно будет сделать КП, счёт или заявку.<br><a class="pill dotted btn" href="#">Открыть каталог</a></div>`;
    return;
  }
  $("cart").innerHTML = `
    <div class="panel"><h3>Корзина</h3>${rows.map((r) => `
      <div class="line">
        <a class="ph" href="#p=${encodeURIComponent(r.sku)}">${pic(img(r.sku), "", false)}</a>
        <div>
          <a class="t" href="#p=${encodeURIComponent(r.sku)}">${esc(short(r.name))}<small class="num">${esc(r.sku)} · ${rub2.format(r.rub)} ₽ за ${esc(r.unit)}</small></a>
          <div class="ctl">
            <span class="stepper sm"><button type="button" data-dec="${esc(r.sku)}" aria-label="Меньше">−</button><input type="number" inputmode="numeric" min="1" value="${r.qty}" data-qty="${esc(r.sku)}" aria-label="Количество, ${esc(r.unit)}"><button type="button" data-inc="${esc(r.sku)}" aria-label="Больше">+</button></span>
            <span class="sum num">${rub2.format(r.rub * r.qty)} ₽</span>
          </div>
          ${STORES.length && r.qty > stock(r.sku) ? `<div class="warn">На складе ${fmt.format(stock(r.sku))} ${esc(r.unit)}</div>` : ""}
        </div>
      </div>`).join("")}
    </div>
    <div class="panel summary">
      <div class="row"><span>Позиций</span><span>${rows.length}</span></div>
      <div class="tot"><span>Итого с НДС</span><b class="num">${rub2.format(cartTotal())} ₽</b></div>
      <button type="button" class="btn dark full" data-go="doc/quote">Коммерческое предложение</button>
      <button type="button" class="btn full" data-go="doc/invoice">Счёт на оплату</button>
      <button type="button" class="btn full" data-go="doc/order">Заявка на закупку</button>
      <button type="button" class="linkbtn" id="clear">Очистить корзину</button>
    </div>`;
  $("clear").onclick = () => { if (confirm("Очистить корзину?")) { cart = {}; save(); renderCart(); } };
}

function setQty(sku, n) {
  if (n >= 1) cart[sku] = n; else delete cart[sku];
  save();
  const y = $("cart").scrollTop, wy = scrollY;
  renderCart();
  $("cart").scrollTop = y; scrollTo(0, wy);
}

// ---------- КП, счёт и заявка: продавец, номер, клиент, «Создать PDF» ----------
function renderDoc(kind) {
  if (!DOCS[kind] || !Object.keys(cart).length) return false;
  const pick = kind === "order" ? "purchaser" : "seller"; // в заявке на закупку — кто закупает
  const si = SELLERS[store.get(pick, 0)] ? store.get(pick, 0) : 0;
  const noKey = (i) => `no:${kind}:${SELLERS[i].inn}`;
  const order = kind === "order", invoice = kind === "invoice";
  const startNo = (i) => invoice ? (AQ_URL ? "" : aq(store.get("no:aq", 1))) : store.get(noKey(i), 1); // счёт — сквозной номер AQ на оба ИП
  const opts = store.get("docOpts", { photos: true, arts: true });
  const b = store.get("buyer", {});
  const n = Object.keys(cart).length;
  const field = (id, label, type = "text", mode = "") => `<label class="f" for="b_${id}">${label}</label><input id="b_${id}" type="${type}" ${mode ? `inputmode="${mode}"` : ""} value="${esc(b[id] || "")}">`;
  const sw = (id, t, sub) => `<label class="switch toggle"><span>${t}<small>${sub}</small></span><input type="checkbox" id="o_${id}" ${opts[id] ? "checked" : ""}></label>`;
  $("doc").innerHTML = `
    <div class="panel">
      <h1 class="title">${DOCS[kind]}</h1>
      <p class="muted num">${n} ${plural(n, ["позиция", "позиции", "позиций"])}${order ? ", без цен — для поставщика" : ` на ${rub2.format(cartTotal())} ₽`}</p>
    </div>
    <div class="panel form">
      <label class="f" for="seller">${order ? "Кто закупает" : "Продавец"}</label>
      <select id="seller">${SELLERS.map((s, i) => `<option value="${i}" ${i === si ? "selected" : ""}>ИП ${esc(s.short)}${order ? "" : `, ${s.vatRate ? "НДС " + s.vatRate + "%" : "без НДС"}`}</option>`).join("")}</select>
      <div class="two">
        <div><label class="f" for="docNo">Номер</label><input id="docNo" ${invoice ? `type="text" autocapitalize="characters" placeholder="${AQ_URL ? "AQ — автоматически" : ""}"` : 'type="number" inputmode="numeric" min="1"'} value="${startNo(si)}"></div>
        <div><label class="f" for="docDate">Дата</label><input id="docDate" type="date" value="${new Date().toLocaleDateString("sv")}"></div>
      </div>
      ${kind === "quote" ? `<label class="f" for="valid">Срок действия, дней</label><input id="valid" type="number" inputmode="numeric" min="1" value="${store.get("validDays", 14)}">` : ""}
      ${order ? "" : `<label class="f" for="discount">Скидка клиенту, %</label><input id="discount" type="number" inputmode="decimal" min="0" max="99" step="0.5" placeholder="0" value="${store.get("discount", "") || ""}">`}
    </div>
    <div class="panel form">
      ${sw("photos", "Фото товаров", "Картинка у каждой позиции")}
      ${order ? "" : sw("arts", "Артикулы", "Выключите, чтобы клиент не видел артикулы")}
    </div>
    <div class="panel form">
      ${order ? "" : `<h3>${kind === "quote" ? "Клиент" : "Покупатель"}</h3>
      ${field("name", "Имя или компания")}
      <div class="two"><div>${field("inn", "ИНН", "text", "numeric")}</div><div>${field("kpp", "КПП", "text", "numeric")}</div></div>
      ${field("address", "Адрес")}
      ${field("phone", "Телефон", "tel")}`}
      <label class="f" for="b_comment">Комментарий в начале документа</label><textarea id="b_comment" rows="3">${esc(store.get("docComment", ""))}</textarea>
    </div>
    <div class="doc-cta"><button type="button" class="btn dark full" id="pdfBtn">Создать PDF</button></div>`;
  const view = $("doc");
  view.querySelectorAll('[id^="b_"]').forEach((el) => el.oninput = () => {
    if (el.id === "b_comment") return store.set("docComment", el.value);
    const cur = store.get("buyer", {}); cur[el.id.slice(2)] = el.value.trim(); store.set("buyer", cur);
  });
  view.querySelectorAll('[id^="o_"]').forEach((el) => el.onchange = () => { const o = store.get("docOpts", { photos: true, arts: true }); o[el.id.slice(2)] = el.checked; store.set("docOpts", o); });
  if ($("valid")) $("valid").oninput = () => store.set("validDays", parseInt($("valid").value) || 14);
  if ($("discount")) $("discount").oninput = () => store.set("discount", Math.min(Math.max(parseFloat($("discount").value) || 0, 0), 99));
  $("seller").onchange = () => { store.set(pick, +$("seller").value); if (!invoice) $("docNo").value = startNo(+$("seller").value); };
  $("pdfBtn").onclick = async () => {
    const i = +$("seller").value, seller = SELLERS[i];
    // фото лежат внутри приложения, поэтому PDF собирается с картинками и без интернета
    const lines = cartLines().map((l) => ({ name: l.name, art: l.sku, qty: l.qty, unit: l.unit, price: l.rub, img: img(l.sku) }));
    let no = parseInt($("docNo").value) || 1;
    if (invoice) {
      const typed = parseInt(($("docNo").value.match(/(\d+)\s*$/) || [])[1]) || 0; // «AQ-000123» или просто «123»
      const d = store.get("discount", 0), b = store.get("buyer", {});
      const sum = Math.round(lines.reduce((t, l) => t + Math.round(l.qty * l.price * (100 - d)) / 100, 0) * 100) / 100;
      $("pdfBtn").disabled = true; $("pdfBtn").textContent = "Получаем номер…";
      no = await aqNumber(typed ? aq(typed) : "", { date: $("docDate").value, seller: seller.short, buyer: b.name || "", inn: b.inn || "", sum, lines: lines.length });
      $("pdfBtn").disabled = false; $("pdfBtn").textContent = "Создать PDF";
    }
    const args = { kind, seller, buyer: store.get("buyer", {}), comment: $("b_comment").value.trim(), lines, no,
      date: $("docDate").value, validDays: $("valid") ? $("valid").value : 0, discount: order ? 0 : store.get("discount", 0), opts: store.get("docOpts", { photos: true, arts: true }) };
    const name = `${SHORT[kind]} Aqueduto ${no} от ${args.date} ${seller.short}`.replace(/[«»"]/g, "").replace(/[.\s]+$/, "");
    if (window.Android) { $("pdfBtn").disabled = true; $("pdfBtn").textContent = "Создаём PDF…"; window.Android.pdf(buildDoc(args), name); }
    else {
      try { localStorage.setItem("docHtml", buildDoc({ ...args, opts: { ...args.opts, toolbar: true } })); } catch (e) { return toast("Документ не открылся: " + e.message); }
      location.href = "doc.html";
    }
    if (invoice) { const next = parseInt(no.slice(3)) + 1; store.set("no:aq", next); $("docNo").value = AQ_URL ? "" : aq(next); }
    else { store.set(noKey(i), no + 1); $("docNo").value = no + 1; }
  };
  return true;
}

// MainActivity вызывает это, когда PDF сохранён в «Загрузки/AQUEDUTO» и открыто окно «Отправить»
window.onPdf = (err, file) => {
  if ($("pdfBtn")) { $("pdfBtn").disabled = false; $("pdfBtn").textContent = "Создать PDF"; }
  toast(err ? "PDF не создан: " + err : `PDF сохранён в «Загрузки/AQUEDUTO»: ${file}`);
};

// ---------- экраны и переходы ----------
// Z Fold 7 разложен (и планшеты): каталог слева, карточка, корзина или документ справа; сложен — один экран
const wide = matchMedia("(min-width: 700px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const PANES = ["catalog", "card", "cart", "doc"];
// куда ведёт «Назад», если приложение открыли сразу на этом экране
const parentOf = (v) => v.view === "card" ? `s=${bySku.get(v.sku).sheet}` : v.view === "doc" ? "cart" : "";
const trail = []; // экраны, пройденные в этом запуске, — чтобы «Назад» знал, есть ли куда возвращаться
let current = { view: "catalog", sheet: null }, scrolls = {}; // прокрутка каждого экрана каталога

function parse(hash) {
  const h = decodeURIComponent(hash.replace(/^#/, ""));
  if (h === "cart") return { view: "cart" };
  if (h.startsWith("p=") && bySku.has(h.slice(2))) return { view: "card", sku: h.slice(2) };
  if (h.startsWith("doc/")) return { view: "doc", kind: h.slice(4) };
  if (h.startsWith("s=") && SHEETS[+h.slice(2)]) return { view: "catalog", sheet: +h.slice(2) };
  return { view: "catalog", sheet: null };
}

// экраны переключаются через адрес (#, #cart, #p=артикул, #doc/quote), поэтому работают и кнопка «Назад», и жест на Android и iPhone
function route() {
  let next = parse(location.hash);
  if (next.view === "card") renderCard(next.sku);
  if (next.view === "doc" && !renderDoc(next.kind)) next = { view: "cart" };
  if (next.view === "cart" || wide.matches) renderCart();
  const key = (v) => "s" + v.sheet;
  if (current.view === "catalog") scrolls[key(current)] = scrollY;
  // разложенный телефон открыли сразу на карточке или корзине — слева раздел этого товара или главный экран
  if (wide.matches && activeSheet === undefined && next.view !== "catalog") {
    activeSheet = next.view === "card" ? bySku.get(next.sku).sheet : null;
    renderTabs(); renderList();
  }
  if (next.view === "catalog" && next.sheet !== activeSheet) {
    activeSheet = next.sheet; section = ""; color = ""; finding = false;
    renderTabs(); renderList();
  }
  if (wide.matches) {
    const right = next.view === "catalog" ? "cart" : next.view;
    for (const id of PANES) $(id).hidden = id !== "catalog" && id !== right;
    $(right).scrollTop = 0;
  } else {
    for (const id of PANES) $(id).hidden = id !== next.view;
    scrollTo(0, next.view === "catalog" ? scrolls[key(next)] || 0 : 0);
  }
  const home = next.view === "catalog" && next.sheet === null;
  $("back").hidden = home || (wide.matches && next.view === "cart");
  $("find").hidden = !home;
  document.body.dataset.view = next.view;
  document.body.toggleAttribute("data-home", home);
  current = next;
}

// фото товара плавно «перетекает» из плитки каталога в карточку и обратно
function navigate() {
  const h = location.hash;
  if (trail.length > 1 && trail[trail.length - 2] === h) trail.pop(); else if (trail[trail.length - 1] !== h) trail.push(h);
  if (!document.startViewTransition || calm.matches) return route();
  const next = parse(h), prev = current;
  const tileImg = (sku) => document.querySelector(`#list a[data-sku="${CSS.escape(sku)}"] img`);
  const heroOf = () => document.querySelector("#gal img");
  let from = null;
  if (next.view === "card" && prev.view !== "card") from = tileImg(next.sku);
  if (prev.view === "card" && next.view === "catalog") from = heroOf();
  if (from) from.style.viewTransitionName = "hero";
  const t = document.startViewTransition(() => {
    if (from) from.style.viewTransitionName = "";
    route();
    const to = next.view === "card" ? heroOf() : prev.view === "card" ? tileImg(prev.sku) : null;
    if (from && to) to.style.viewTransitionName = "hero";
  });
  t.finished.finally(() => document.querySelectorAll("[style*=view-transition-name]").forEach((el) => el.style.viewTransitionName = ""));
}

function back() {
  if (trail.length > 1) history.back();
  else location.replace("#" + parentOf(current));
}

// ---------- события ----------
// фото проявляются за 0,7 с после загрузки (load не всплывает — ловим на перехвате)
document.addEventListener("load", (e) => { if (e.target.tagName === "IMG") e.target.classList.add("in"); }, true);
$("q").addEventListener("input", renderList);
$("in-stock").addEventListener("change", renderList);
$("colors").addEventListener("click", (e) => {
  const t = e.target.closest("[data-color]");
  if (!t) return;
  const swap = () => { color = t.dataset.color; renderTabs(); renderList(); };
  document.startViewTransition && !calm.matches ? document.startViewTransition(swap) : swap();
});
$("back").addEventListener("click", back);
$("find").addEventListener("click", () => { finding = true; renderList(); scrollTo(0, 0); $("q").focus(); });
$("tabs").addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab]");
  if (!t) return;
  const swap = () => { section = t.dataset.tab; renderTabs(); renderList(); };
  document.startViewTransition && !calm.matches ? document.startViewTransition(swap) : swap();
  $("tabs").querySelector(`[aria-selected="true"]`)?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
});
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-add], [data-go], [data-inc], [data-dec], [data-copy]");
  if (!t) return;
  if (t.dataset.copy) copyText(t.dataset.copy);
  if (t.dataset.add) add(t.dataset.add);
  if (t.dataset.go) location.hash = t.dataset.go;
  if (t.dataset.inc) setQty(t.dataset.inc, cart[t.dataset.inc] + 1);
  if (t.dataset.dec) setQty(t.dataset.dec, cart[t.dataset.dec] - 1);
});
$("cart").addEventListener("change", (e) => {
  const sku = e.target.dataset.qty;
  if (sku) setQty(sku, Math.floor(Number(e.target.value)));
});
addEventListener("hashchange", navigate);
wide.addEventListener("change", route); // сложили или разложили телефон

save();
trail.push(location.hash);
route();

// остатки обновляются в репозитории каждый час (.github/workflows/stock.yml) — берём свежие, если есть сеть;
// без сети остаются остатки, с которыми собрано приложение
fetch("https://raw.githubusercontent.com/ronineditingwork-bro/Aqueduto_price/main/www/stock.js", { cache: "no-store" })
  .then((r) => r.ok ? r.text() : Promise.reject(r.status))
  .then((t) => {
    const stores = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)).stores;
    if (!stores?.length) return;
    STORES = stores;
    renderList();
    if (current.view === "card") renderCard(current.sku);
    if (current.view === "cart" || wide.matches) renderCart();
  })
  .catch(() => {});

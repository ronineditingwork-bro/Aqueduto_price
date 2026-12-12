// Проверка на эмуляторе Android (workflow pdf-check): ставит APK, через отладку WebView (debug-сборка) создаёт счёт
// тем же Android.pdf, что кнопка «Создать PDF», и забирает файл из «Загрузок». Результат — в папку out.
const { execSync } = require('child_process');
const fs = require('fs');
const WebSocket = require('ws');
const sh = (c) => execSync(c, { encoding: 'utf8' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [apk, out] = process.argv.slice(2);
(async () => {
  fs.mkdirSync(out, { recursive: true });
  sh(`adb install -r ${apk}`);
  sh('adb logcat -c');
  sh('adb shell am start -W -n ru.aqueduto.price/.MainActivity');
  let sock;
  for (let i = 0; i < 60 && !sock; i++) { sock = (sh('adb shell cat /proc/net/unix').match(/webview_devtools_remote_\d+/) || [])[0]; if (!sock) await sleep(1000); }
  if (!sock) throw new Error('no WebView devtools socket');
  sh(`adb forward tcp:9222 localabstract:${sock}`);
  // Playwright к WebView не подключается — говорим с ним по протоколу DevTools напрямую
  let target;
  for (let i = 0; i < 30 && !target; i++) {
    try { target = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((t) => t.type === 'page' && t.url.includes('index.html')); } catch (e) { }
    if (!target) await sleep(1000);
  }
  if (!target) throw new Error('no index.html page in WebView');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
  let seq = 0;
  const call = (method, params) => new Promise((ok, no) => {
    const id = ++seq;
    ws.on('message', function h(m) { const d = JSON.parse(m); if (d.id !== id) return; ws.off('message', h); d.error ? no(new Error(JSON.stringify(d.error))) : ok(d.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (fn) => { const r = await call('Runtime.evaluate', { expression: `(${fn})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  for (let i = 0; i < 30 && !(await ev(() => !!(window.PRICE && window.CATALOG && typeof buildDoc === 'function'))); i++) await sleep(1000);
  const res = await ev(() => new Promise((ok) => {
    window.onPdf = (err, file) => ok({ err, file });
    const items = window.PRICE.sheets.flatMap((s) => s.groups.flatMap((g) => g.items));
    const lines = ['CAN0150', 'OVO0110', 'CLA0200'].map((sku, k) => { const i = items.find((x) => x.sku === sku);
      return { name: i.name, art: i.sku, qty: k + 1, unit: i.unit, price: i.rub, img: (window.CATALOG[i.sku] || {}).images?.[0] }; });
    Android.pdf(buildDoc({ kind: 'invoice', seller: SELLERS[0], buyer: { name: 'ООО «Клиент»', inn: '2310000000' }, lines, no: 'AQ-000001',
      date: '2026-12-11', opts: { photos: true, arts: true } }), 'selftest');
    setTimeout(() => ok({ err: 'timeout' }), 60000);
  }));
  fs.writeFileSync(`${out}/result.json`, JSON.stringify(res, null, 1));
  await sleep(1500);
  try { sh(`adb pull /sdcard/Download/AQUEDUTO/selftest.pdf ${out}/selftest.pdf`); } catch (e) { fs.writeFileSync(`${out}/pull-error.txt`, String(e)); }
  fs.writeFileSync(`${out}/logcat.txt`, sh('adb logcat -d').split('\n').filter((l) => /AQPDF|hidden|PdfPrinter|AwPdf|AwPrint|FATAL|AndroidRuntime/i.test(l)).join('\n'));
  sh(`adb exec-out screencap -p > ${out}/screen.png`);
  console.log(JSON.stringify(res));
  ws.close();
})().catch((e) => { fs.writeFileSync(`${out}/error.txt`, String(e && e.stack || e)); console.error(e); process.exitCode = 1; });

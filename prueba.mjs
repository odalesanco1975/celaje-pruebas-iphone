// Pruebas de celaje.app en el Safari de iPhone (simulador de Apple), en un Mac de GitHub Actions.
// Arranca el simulador, abre la web, la recorre y guarda capturas en capturas/ (y un informe.txt).
// Dos formas de manejar Safari:
//   1) simctl: abrir la dirección y hacer capturas de la pantalla entera (siempre funciona, sin tocar nada);
//   2) safaridriver (WebDriver de Apple) con el simulador: tocar pestañas, abrir hojas y leer errores.
import { execSync, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';

const URL = process.env.URL || 'https://celaje.app/app/';
const DISP = process.env.DISPOSITIVO || 'iPhone 16';
const PRUEBAS = (process.env.PRUEBAS || 'inicio,pestanas,widgets').split(',').map(s => s.trim());
const LAT = 43.329, LON = -2.988; // Leioa (Bizkaia), sitio de prueba
const OUT = 'capturas';
fs.mkdirSync(OUT, { recursive: true });

const informe = [];
const log = (...a) => { const s = a.join(' '); console.log(s); informe.push(s); };
const sh = (c, quiet) => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', quiet ? 'ignore' : 'pipe'] }); } catch (e) { if (!quiet) log('  (falló:', c, '→', String(e.stderr || e.message).trim().slice(0, 300) + ')'); return null; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0;
const captura = nombre => { const f = `${OUT}/${String(++n).padStart(2, '0')}-${nombre}.png`; sh(`xcrun simctl io "${UDID}" screenshot "${f}"`); log('📸', f); };

// ---------- Simulador: el modelo pedido con el iOS más nuevo instalado ----------
const lista = JSON.parse(sh('xcrun simctl list devices available -j')).devices;
const ver = k => (k.match(/iOS-(\d+)-(\d+)/) || [0, 0, 0]).slice(1).map(Number);
const runtimes = Object.keys(lista).filter(k => k.includes('iOS')).sort((a, b) => { const [a1, a2] = ver(a), [b1, b2] = ver(b); return b1 - a1 || b2 - a2; });
let UDID = null, RT = null;
for (const rt of runtimes) { const d = lista[rt].find(x => x.name === DISP); if (d) { UDID = d.udid; RT = rt; break; } }
if (!UDID) { // si no está ese modelo, el primer iPhone del iOS más nuevo
  for (const rt of runtimes) { const d = lista[rt].find(x => /^iPhone/.test(x.name)); if (d) { UDID = d.udid; RT = rt; log('No está', DISP, '→ uso', d.name); break; } }
}
if (!UDID) { log('No hay simuladores de iPhone'); fs.writeFileSync(`${OUT}/informe.txt`, informe.join('\n')); process.exit(1); }
log('Simulador:', DISP, RT.replace(/.*SimRuntime\./, ''), UDID);
// En castellano y con hora de España (antes de arrancarlo: se lee al arrancar)
const prefs = `${process.env.HOME}/Library/Developer/CoreSimulator/Devices/${UDID}/data/Library/Preferences/.GlobalPreferences.plist`;
sh(`defaults write "${prefs}" AppleLanguages -array es-ES`);
sh(`defaults write "${prefs}" AppleLocale -string es_ES`);
sh(`xcrun simctl boot "${UDID}"`, true);
sh(`xcrun simctl bootstatus "${UDID}" -b`);
// (escribirlo antes de arrancar no bastó: las preguntas del sistema salían en inglés) → con el iPhone encendido y reiniciar
sh(`xcrun simctl spawn "${UDID}" defaults write -g AppleLanguages -array es-ES`);
sh(`xcrun simctl spawn "${UDID}" defaults write -g AppleLocale -string es_ES`);
sh(`xcrun simctl shutdown "${UDID}"`, true);
sh(`xcrun simctl boot "${UDID}"`, true);
sh(`xcrun simctl bootstatus "${UDID}" -b`);
sh(`xcrun simctl status_bar "${UDID}" override --time 9:41 --batteryLevel 100 --cellularBars 4`, true);
sh(`xcrun simctl location "${UDID}" set ${LAT},${LON}`);
sh(`xcrun simctl privacy "${UDID}" grant location com.apple.mobilesafari`, true);
// Recién arrancado, el iPhone tarda en estar listo (la primera vez falló «openurl» por tiempo): esperar y abrir Safari
await sleep(45000);
sh(`xcrun simctl launch "${UDID}" com.apple.mobilesafari`);
await sleep(15000);
const abrir = async url => {
  for (let i = 1; i <= 3; i++) {
    if (sh(`xcrun simctl openurl "${UDID}" "${url}"`) !== null) return true;
    log('  reintento', i); await sleep(20000);
  }
  return false;
};

// ---------- 1) Con simctl: abrir y mirar ----------
if (PRUEBAS.includes('inicio')) {
  log('\n== Inicio (abrir la dirección en Safari) ==');
  await abrir(URL);
  await sleep(8000); captura('safari-cargando');
  await sleep(15000); captura('safari-inicio');
  await sleep(10000); captura('safari-inicio-2');
}

// ---------- 2) Con safaridriver ----------
const necesitaWD = PRUEBAS.some(p => p === 'pestanas' || p === 'widgets' || p === 'marcha' || p === 'diurno' || p === 'parte' || p === 'novedades' || p === 'estacion' || p === 'sitios' || p === 'horas');
if (necesitaWD) {
  log('\n== safaridriver ==');
  const drvLog = fs.openSync(`${OUT}/safaridriver.log`, 'w');
  const drv = spawn('safaridriver', ['-p', '4444', '--diagnose'], { stdio: ['ignore', drvLog, drvLog] });
  drv.on('exit', c => log('safaridriver terminó con código', c));
  let listo = false;
  for (let i = 0; i < 30 && !listo; i++) {
    await sleep(1000);
    for (const h of ['127.0.0.1', 'localhost']) {
      try { const r = await fetch(`http://${h}:4444/status`); if (r.ok) { listo = h; log('safaridriver listo en', h, JSON.stringify(await r.json()).slice(0, 200)); break; } } catch { }
    }
  }
  if (!listo) log('safaridriver no responde (ver safaridriver.log)');
  const wd = async (method, path, body) => {
    const r = await fetch(`http://${listo || '127.0.0.1'}:4444${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(j).slice(0, 400)}`);
    return j.value;
  };
  // Safari tiene que estar ya abierto con una página (sin el paso «inicio», la sesión no llegaba a conectar)
  if (!PRUEBAS.includes('inicio')) { await abrir(URL); await sleep(15000); }
  let sid = null;
  for (let i = 1; i <= 3 && !sid; i++) {
    try {
      const s = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': UDID } } });
      sid = s.sessionId; log('Sesión de WebDriver:', sid);
    } catch (e) { log(`No se pudo abrir WebDriver (intento ${i}):`, e.message.slice(0, 300)); await sleep(15000); }
  }
  if (sid) {
    const js = (code, args = []) => wd('POST', `/session/${sid}/execute/sync`, { script: code, args });
    const jsa = (code, args = []) => wd('POST', `/session/${sid}/execute/async`, { script: code, args });
    const ir = url => wd('POST', `/session/${sid}/url`, { url });
    const shotWeb = async nombre => { try { const b64 = await wd('GET', `/session/${sid}/screenshot`); const f = `${OUT}/${String(++n).padStart(2, '0')}-${nombre}-web.png`; fs.writeFileSync(f, Buffer.from(b64, 'base64')); log('📸', f); } catch (e) { log('captura web falló', e.message); } };
    try {
      // Primera visita: se marca que la guía de instalación ya se vio (si no, tapa la app) y se recarga
      await ir(URL); await sleep(3000);
      await js(`try { localStorage.setItem('celaje.webInstalar', String(Date.now())); } catch (e) {} return true;`);
      await ir(URL); await sleep(12000);
      // Ubicación: la pregunta de Safari es del sistema y WebDriver no la puede contestar (comprobado el 05/12), así que la
      // página recibe Leioa sin preguntar; después, «Continuar» en el aviso propio (puente_web.js)
      await js(`const pos = { coords: { latitude: ${LAT}, longitude: ${LON}, accuracy: 20, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() };
        const g = navigator.geolocation;
        g.getCurrentPosition = ok => setTimeout(() => ok(pos), 300);
        g.watchPosition = ok => { setTimeout(() => ok(pos), 300); return 1; };
        g.clearWatch = () => {};
        if (navigator.permissions) { const q = navigator.permissions.query.bind(navigator.permissions); navigator.permissions.query = d => d && d.name === 'geolocation' ? Promise.resolve({ state: 'granted', onchange: null, addEventListener() {}, removeEventListener() {} }) : q(d); }
        return true;`);
      const aviso = await js(`const b = document.querySelector('.wu-ok'); if (b) { b.click(); return true; } return false;`);
      log('Aviso de ubicación:', aviso ? 'tocado «Continuar» (ubicación simulada: Leioa)' : 'no salió');
      await sleep(15000);
      // Cerrar lo que salga la primera vez (Novedades de la versión, recorrido guiado…) para que se vean las pestañas
      const cerrarHojas = () => js(`let n = 0; for (const b of document.querySelectorAll('.sheet:not([hidden]) [data-close]')) { if (b.offsetParent) { b.click(); n++; } } return n;`);
      for (let k = 0; k < 3; k++) { const c = await cerrarHojas(); if (!c) break; log('Hojas cerradas al empezar:', c); await sleep(1200); }
      // Errores de la página: se recogen desde aquí (los de antes los manda la propia web al servidor)
      await js(`window.__err = []; addEventListener('error', e => window.__err.push(String(e.message))); addEventListener('unhandledrejection', e => window.__err.push('promesa: ' + String(e.reason))); return true;`);
      const info = await js(`return { ua: navigator.userAgent, ancho: innerWidth, alto: innerHeight, html: document.documentElement.className, version: (window.CELAJE_WEB_BUILD || {}).version, build: (window.CELAJE_WEB_BUILD || {}).build, standalone: !!navigator.standalone };`);
      log('Página:', JSON.stringify(info));
      captura('app'); await shotWeb('app');

      if (PRUEBAS.includes('pestanas')) {
        log('\n== Pestañas ==');
        const tabs = await js(`return [...document.querySelectorAll('button[data-tab]')].filter(b => !b.hidden && b.offsetParent).map(b => b.dataset.tab);`);
        log('Pestañas visibles:', tabs.join(', '));
        for (const t of tabs) {
          await js(`document.querySelector('button[data-tab="' + arguments[0] + '"]').click(); return true;`, [t]);
          await sleep(t === 'mapa' || t === 'camaras' ? 9000 : 5000);
          if (await cerrarHojas()) await sleep(1000);
          captura('pestana-' + t);
        }
        await js(`document.querySelector('button[data-tab="hoy"]').click(); return true;`);
        await sleep(2000);
      }

      // Pantalla de novedades y recorrido guiado de cada pestaña (01/01/2027): qué pasos salen y si el globo cabe en la pantalla
      if (PRUEBAS.includes('novedades')) {
        log('\n== Novedades y recorridos ==');
        await js(`document.querySelector('[data-nov-open]').click(); return true;`); await sleep(2000);
        log(await js(`const s = document.getElementById('novSheet'); return document.getElementById('novTitle').textContent + ': ' + [...s.querySelectorAll('h3')].map(h => h.innerText.replace(/\\s+/g, ' ')).join(' | ') + ' · se sale de ancho: ' + (s.scrollWidth > s.clientWidth + 1);`));
        captura('novedades'); await cerrarHojas(); await sleep(1000);
        for (const t of ['hoy', 'dias', 'mar', 'monte', 'mapa', 'cielo', 'viaje', 'hogar']) {
          await js(`const b = document.querySelector('button[data-tab="' + arguments[0] + '"]'); if (b) b.click(); return !!b;`, [t]); await sleep(t === 'mapa' ? 8000 : 4000);
          await js(`document.getElementById('btnHelp').click(); return true;`); await sleep(1500);
          const pasos = [], mal = [];
          for (let k = 0; k < 20; k++) {
            const p = await js(`const b = document.getElementById('tourBox'); if (!b) return null; const r = b.getBoundingClientRect(); return { t: b.querySelector('b').textContent, n: b.querySelector('.tour-n').textContent, ok: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight };`);
            if (!p) break;
            pasos.push(p.t); if (!p.ok) mal.push(p.t);
            if (/altavoz|voz alta|carreteras|Espacial/.test(p.t)) captura('recorrido-' + t + '-' + k);
            await js(`document.querySelector('#tourBox [data-tour="next"]').click(); return true;`); await sleep(900);
          }
          log(`${t}: ${pasos.length} pasos: ${pasos.join(' | ')}${mal.length ? ' · SE SALEN: ' + mal.join(', ') : ''}`);
        }
      }
      // Cambiar de ubicación (02/01/2027): fuera se esconde lo que no tiene datos y al volver sale todo otra vez
      if (PRUEBAS.includes('sitios')) {
        log('\n== Cambiar de ubicación ==');
        try {
          const { SITIOS, recorre } = await import('./recorre.mjs');
          await js(`localStorage.setItem('celaje.saved', arguments[0]); localStorage.setItem('celaje.sel', '"t1"'); localStorage.setItem('celaje.gps', 'null'); setTimeout(() => location.reload(), 100); return true;`, [JSON.stringify(SITIOS)]);
          await sleep(15000); await cerrarHojas(); await sleep(1000);
          await js(`window.__err = []; addEventListener('error', e => window.__err.push(String(e.message))); return true;`);
          const mal = await recorre(c => js('return ' + c.trim() + ';'), log, sleep, ['t1', 't2', 't1', 't5', 't3', 't2', 't4', 't1']);
          captura('sitios-vuelta-leioa');
          await js(`document.getElementById('placeName').click(); document.querySelector('#placeList [data-pid="t2"]').click(); return true;`); await sleep(6000); captura('sitios-mexico');
          log('FALLOS:', mal, 'errores:', JSON.stringify(await js('return window.__err || [];')));
        } catch (e) { log('sitios falló:', e.message.slice(0, 300)); }
      }
      // Viaje con la hora del lugar de salida (02/01/2027)
      if (PRUEBAS.includes('horas')) {
        log('\n== Viaje: la hora del lugar de salida ==');
        try {
          const P = (name, lat, lon, cc) => ({ name, lat, lon, cc });
          const C = [['America/Mexico_City', P('Ciudad de México', 19.4326, -99.1332, 'MX'), P('Puebla', 19.0414, -98.2063, 'MX')], ['Atlantic/Canary', P('Las Palmas', 28.1235, -15.4363, 'ES'), P('Maspalomas', 27.7606, -15.586, 'ES')], ['Europe/Madrid', P('Leioa', 43.3274, -2.9877, 'ES'), P('Burgos', 42.3439, -3.6969, 'ES')]];
          await js(`localStorage.setItem('celaje.trips', arguments[0]); localStorage.setItem('celaje.tab', '"viaje"'); setTimeout(() => location.reload(), 100); return true;`, [JSON.stringify(C.map(([, from, to], i) => ({ id: 'v' + i, label: from.name + ' → ' + to.name, from, to, vias: [] })))]);
          await sleep(15000); await cerrarHojas(); await sleep(1000);
          await js(`window.__err = []; addEventListener('error', e => window.__err.push(String(e.message))); return true;`);
          log('hora del simulador:', await js('return Intl.DateTimeFormat().resolvedOptions().timeZone + " " + new Date().toString();'));
          let mal = 0;
          for (let i = 0; i < C.length; i++) {
            await js(`document.getElementById('tripRes').innerHTML = ''; document.querySelector('#tripSaved [data-trip="' + arguments[0] + '"] span').click(); return true;`, [i]);
            for (let k = 0; k < 30 && !(await js("return !!document.querySelector('#tripRes .trip-tl');")); k++) await sleep(1000);
            await sleep(1500);
            const e = await js(`const q = s => (document.querySelector(s) || {}).textContent || ''; return { hora: document.getElementById('tripTime').value, fila: q('.tl-row b'), pista: q('#tripHint'), nota: q('#tripRes > .trip-hint'), err: document.getElementById('tripErr').hidden ? '' : q('#tripErr') };`);
            const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: C[i][0], hour: '2-digit', minute: '2-digit' }).split(':').map(Number), [a, b] = e.hora.split(':').map(Number);
            const d = (a * 60 + b - h * 60 - m + 1440) % 1440, ok = d >= 0 && d <= 45 && e.hora === e.fila; if (!ok) mal++;
            log((ok ? 'bien ' : 'MAL  ') + C[i][1].name + ' (allí, ' + h + ':' + m + '):', JSON.stringify(e)); captura('horas-' + i);
          }
          log('FALLOS:', mal, 'errores:', JSON.stringify(await js('return window.__err || [];')));
        } catch (e) { log('horas falló:', e.message.slice(0, 300)); }
      }
      // La Estación Espacial en el mapa del cielo (02/01/2027): un paso de verdad de la próxima noche, recorrido animado y, con
      // el reloj de la página adelantado, en directo
      if (PRUEBAS.includes('estacion')) {
        log('\n== La Estación Espacial en Cielo de noche ==');
        try {
          const q = await js(`const C = [['Las Palmas', 28.1, -15.4], ['Leioa', 43.33, -2.99], ['Madrid', 40.42, -3.7], ['Sevilla', 37.39, -5.99], ['Barcelona', 41.39, 2.17]];
            return fetch('https://celaje.odalesanco.workers.dev/iss').then(r => r.json()).then(o => { const r = []; for (const c of C) for (const p of Iss.passes(o.e || o, c[1], c[2], Date.now(), Date.now() + 18 * 36e5, null)) if (p.max.alt >= 25 && p.to.t - p.from.t >= 150000) r.push({ n: c[0], lat: c[1], lon: c[2], f: p.from.t, t: p.to.t }); r.sort((a, b) => a.f - b.f); return r[0] || null; });`);
          log('paso:', JSON.stringify(q), q ? new Date(q.f).toISOString() : '');
          if (q) {
            await js(`localStorage.setItem('celaje.saved', JSON.stringify([{ id: 't1', name: arguments[0].n, lat: arguments[0].lat, lon: arguments[0].lon, tz: 'Europe/Madrid' }])); localStorage.setItem('celaje.sel', '"t1"'); setTimeout(() => location.reload(), 100); return true;`, [q]);
            await sleep(15000);
            await js(`for (const b of document.querySelectorAll('button')) if (b.offsetParent && /^(Ahora no|Cerrar|✕|×)$/.test(b.textContent.trim())) b.click(); const n = document.getElementById('novSheet'); if (n && !n.hidden) n.querySelector('button').click(); document.querySelector('button[data-tab="cielo"]').click(); return true;`);
            await sleep(6000);
            log('tarjeta:', await js(`return document.getElementById('iss').innerText.slice(0, 120).replace(/\\n/g, ' ');`), '· botón:', await js(`const b = document.getElementById('issMapa'); if (b) b.click(); return !!b;`));
            await sleep(3500); captura('estacion-recorrido-1'); await sleep(3500); captura('estacion-recorrido-2'); await sleep(6000); captura('estacion-quieta');
            await js(`const D = Date, off = arguments[0] - D.now(); class F extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } } window.Date = F; document.getElementById('skyNow').click(); return true;`, [q.f + 60000]);
            await sleep(1500); captura('estacion-directo-1'); log('hora del mapa:', await js(`return document.getElementById('skyTime').textContent;`)); await sleep(25000); captura('estacion-directo-2');
            log('hora del mapa 25 s después:', await js(`return document.getElementById('skyTime').textContent;`));
          }
          log('Errores de la página:', JSON.stringify(await js('return window.__err || [];')));
        } catch (e) { log('estación falló:', e.message.slice(0, 300)); }
      }
      // El altavoz de las tarjetas (28/12/2026): se toca de verdad (Safari no deja hablar sin un toque), y se apunta lo que
      // dice y cuándo empieza y acaba cada voz
      if (PRUEBAS.includes('parte')) {
        log('\n== El parte en voz alta ==');
        await js(`window.__voz = []; const sp = speechSynthesis.speak.bind(speechSynthesis);
          speechSynthesis.speak = u => { const x = { texto: u.text, voz: u.voice && u.voice.name, lang: u.lang }; window.__voz.push(x); const t0 = performance.now();
            for (const e of ['start', 'end', 'error']) u.addEventListener(e, ev => { x[e] = Math.round(performance.now() - t0) + (ev.error ? ' ' + ev.error : ''); }); return sp(u); };
          return true;`);
        const tocar = async sel => { const e = await wd('POST', `/session/${sid}/element`, { using: 'css selector', value: sel }); await wd('POST', `/session/${sid}/element/${Object.values(e)[0]}/click`, {}); };
        // Dos formas de tocar: la del elemento y la de un dedo en la pantalla (acciones W3C); y qué toques llegan a la página
        await js(`window.__toques = []; for (const e of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click']) document.addEventListener(e, x => window.__toques.push(e + ':' + ((x.target.closest('.card-voz') && 'ALTAVOZ') || x.target.className?.baseVal || x.target.className || x.target.tagName)), true);
          for (const b of document.querySelectorAll('.cw-box')) b.remove(); return true;`);
        const toques = async () => (await js('const a = window.__toques.join(" "); window.__toques = []; return a;')) || '(ninguno)';
        const dedo = async sel => { const r = await js(`const r = document.querySelector('${sel.replace(/"/g, '\\"').replace(/'/g, "\\'")}').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };`);
          await wd('POST', `/session/${sid}/actions`, { actions: [{ type: 'pointer', id: 'dedo', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, origin: 'viewport', ...r }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 90 }, { type: 'pointerUp', button: 0 }] }] }); return r; };
        await js(`document.querySelector('button[data-tab="hoy"]').click(); document.getElementById('hourlyCard').scrollIntoView({ block: 'center' }); return true;`); await sleep(1500);
        const plegada = () => js(`return document.getElementById('hourlyCard').classList.contains('folded');`);
        for (const [n, fn] of [['elemento', tocar], ['dedo', dedo]]) {
          try { await fn('#hourlyCard .card-title .chev'); await sleep(900); log(n, '· flecha de plegar → plegada:', await plegada(), '·', await toques()); if (await plegada()) { await js(`document.querySelector('#hourlyCard .card-title').click(); return true;`); await sleep(700); await toques(); } } catch (e) { log(n, 'flecha falló', e.message.slice(0, 200)); }
          try { await fn('#btnAlerts'); await sleep(900); log(n, '· campana → abierta:', await js(`return !document.getElementById('alertsSheet').hidden;`), '·', await toques()); await cerrarHojas(); await sleep(500); await toques(); } catch (e) { log(n, 'campana falló', e.message.slice(0, 200)); }
          try { await fn('[data-voz=dia]'); await sleep(2500); log(n, '· altavoz → encendido:', await js(`return document.querySelector('[data-voz=dia]').className;`), 'hablando:', await js('return speechSynthesis.speaking;'), 'veces:', await js('return window.__voz.length;'), '·', await toques()); captura('altavoz-' + n); await js(`if (document.querySelector('.card-voz.on')) document.querySelector('.card-voz.on').click(); return true;`); await sleep(700); await toques(); } catch (e) { log(n, 'altavoz falló', e.message.slice(0, 200)); }
        }
        try { await js(`document.querySelector('[data-voz=dia]').click(); return true;`); await sleep(2500); log('clic desde el código → ', JSON.stringify(await js(`return { clase: document.querySelector('[data-voz=dia]').className, voz: window.__voz };`))); await js(`if (document.querySelector('.card-voz.on')) document.querySelector('.card-voz.on').click(); return true;`); await sleep(700); } catch (e) { log('clic código falló', e.message.slice(0, 200)); }
        const estado = () => js(`return { ultima: window.__voz[window.__voz.length - 1] || null, veces: window.__voz.length, encendidos: [...document.querySelectorAll('.card-voz.on')].map(x => x.dataset.voz), hablando: speechSynthesis.speaking, ventana: !document.getElementById('parteSheet').hidden };`);
        for (const [que, tab] of [['dia', 'hoy'], ['dias', 'dias'], ['finde', 'dias']]) {
          try {
            await js(`document.querySelector('button[data-tab="${tab}"]').click(); return true;`); await sleep(2000);
            await js(`const c = document.querySelector('[data-voz="${que}"]').closest('.card'); if (c.classList.contains('folded')) c.querySelector('.card-title').click(); c.scrollIntoView({ block: 'center' }); return true;`); await sleep(1500);
            await tocar(`[data-voz="${que}"]`); await sleep(2500);
            log(que, 'a los 2,5 s:', JSON.stringify(await estado())); captura('parte-' + que);
            if (que === 'dias') { await tocar('[data-voz="dias"]'); await sleep(1200); log('dias, tocado otra vez para parar:', JSON.stringify(await estado())); continue; }
            let e; for (let k = 0; k < 40; k++) { e = await estado(); if (!e.encendidos.length) break; await sleep(1500); }
            log(que, 'al acabar:', JSON.stringify(e));
          } catch (e) { log(que, 'falló:', e.message.slice(0, 300)); }
        }
        // Cambiar de una tarjeta a otra mientras habla: se calla la primera y empieza la segunda
        try { await tocar('[data-voz="dias"]'); await sleep(2500); await tocar('[data-voz="finde"]'); await sleep(2500); log('de dias a finde:', JSON.stringify(await estado())); await tocar('[data-voz="finde"]'); await sleep(800); log('parado:', JSON.stringify(await estado())); }
        catch (e) { log('cambio falló:', e.message.slice(0, 300)); }
        log('Alertas (no debe estar en la web):', await js(`document.getElementById('btnAlerts').click(); return !!document.querySelector('[data-al-item="parte"]');`));
        log('Errores de la página:', JSON.stringify(await js('return window.__err;')));
      }

      if (PRUEBAS.includes('widgets')) {
        log('\n== Ajustes → Widgets ==');
        const r = await js(`const b = document.getElementById('btnWidgets'); if (!b) return 'sin botón'; const vis = getComputedStyle(b).display !== 'none'; b.click(); return vis ? 'botón visible' : 'botón OCULTO';`);
        log(r);
        await sleep(1500);
        // Bajar por la hoja haciendo capturas
        for (let k = 0; k < 6; k++) {
          const fin = await js(`const sh = document.getElementById('widgetSheet'); let el = sh; while (el && el.scrollHeight <= el.clientHeight + 4) el = [...el.children].find(c => c.scrollHeight > c.clientHeight + 4) || null; el = el || sh;
            el.scrollTop = arguments[0] * (el.clientHeight - 80); return el.scrollTop + el.clientHeight >= el.scrollHeight - 2;`, [k]);
          await sleep(700); captura('widgets-' + (k + 1));
          if (fin) break;
        }
        await js(`const c = document.querySelector('#widgetSheet [data-close]'); if (c) c.click(); return true;`);
      }

      // ---------- Modo «En marcha» (18/12/2026): Viaje → ruta → «🧪 Simular» (solo en la web de prueba) ----------
      // Se apunta lo que dice en voz alta (speechSynthesis.speak), si la pantalla se queda encendida (Wake Lock) y lo que
      // contesta RideStatus; capturas cada ~12 s.
      if (PRUEBAS.includes('marcha')) {
        log('\n== En marcha ==');
        await js(`window.__voz = []; const sp = speechSynthesis.speak.bind(speechSynthesis);
          speechSynthesis.speak = u => { window.__voz.push(u.text); return sp(u); };
          window.__wl = []; if (navigator.wakeLock) { const rq = navigator.wakeLock.request.bind(navigator.wakeLock);
            navigator.wakeLock.request = t => rq(t).then(s => { window.__wl.push('ok'); return s; }, e => { window.__wl.push('error: ' + e.message); throw e; }); }
          return true;`);
        const vozInfo = await js(`const v = speechSynthesis.getVoices(); return { total: v.length, es: v.filter(x => /^es/i.test(x.lang)).map(x => x.name + ' (' + x.lang + ')').slice(0, 8), wakeLock: !!navigator.wakeLock };`);
        log('Voces:', JSON.stringify(vozInfo));
        const ruta = async (desde, hasta, nombre, segs) => {
          log(`- ${desde || 'Mi ubicación'} → ${hasta}`);
          await js(`document.querySelector('button[data-tab="viaje"]').click(); return true;`);
          await sleep(2500);
          if (await cerrarHojas()) await sleep(1000);
          const pon = async (k, q) => {
            const r = await js(`const f = document.querySelector('#tripFields .trip-field[data-k="' + arguments[0] + '"]'); if (!f) return 'sin campo';
              const i = f.querySelector('input'); i.focus(); i.value = arguments[1]; i.dispatchEvent(new Event('input', { bubbles: true }));
              const b = f.querySelector('.trip-sug button'); if (!b) return 'sin sugerencias'; const t = b.textContent; b.click(); return 'elegido ' + t;`, [k, q]);
            log('  ', k, '→', r); await sleep(600);
          };
          if (desde) await pon('from', desde);
          await pon('to', hasta);
          // (sin el resultado anterior: si no, se tocaba el «Simular» de la ruta de antes)
          await js(`const o = document.getElementById('tripLiveSim'); if (o) o.remove(); document.getElementById('tripGo').click(); return true;`);
          let listo = false;
          // («Calculando la ruta y el tiempo…» sale en el mismo sitio que los errores: eso no es terminar)
          for (let i = 0; i < 60 && !listo; i++) { await sleep(1500); listo = await js(`const e = document.getElementById('tripErr'); return !!document.getElementById('tripLiveSim') || !!(e && !e.hidden && !/^Calculando/.test(e.textContent));`); }
          const res = await js(`const e = document.getElementById('tripErr'); return { error: e && !e.hidden && !/^Calculando/.test(e.textContent) ? e.textContent : null, avisos: [...document.querySelectorAll('#tripRes .trip-warn')].map(x => x.textContent.trim()).slice(0, 6), sim: !!document.getElementById('tripLiveSim'), marcha: !!document.getElementById('tripLive') };`);
          log('  Resultado de Viaje:', JSON.stringify(res));
          await js(`const c = document.getElementById('tripResCard'); if (c) c.scrollIntoView(); return true;`);
          await sleep(1500); captura(`marcha-${nombre}-viaje`);
          if (!res.sim) { log('  NO sale el botón «🧪 Simular»'); return; }
          await js(`document.getElementById('tripLiveSim').click(); return true;`);
          const t0 = Date.now();
          let k = 0, fin = false;
          while (Date.now() - t0 < segs * 1000 && !fin) {
            await sleep(12000);
            const st = await jsa(`const done = arguments[arguments.length - 1];
              window.HybridWebView.InvokeDotNet('RideStatus', ['0']).then(s => done({ on: s.on, joined: s.joined, trip: s.trip ? { name: s.trip.name, km: s.trip.km, next: s.trip.next, radarKm: s.trip.radarKm, road: s.trip.road, gas: s.trip.gas && (s.trip.gas.brand + ' ' + s.trip.gas.price) } : null,
                avisos: (s.alerts || []).map(a => a.title + ': ' + a.text), cabecera: (document.getElementById('rideHead') || {}).textContent }), e => done({ error: String(e) }));`);
            log(`  [${Math.round((Date.now() - t0) / 1000)} s]`, JSON.stringify(st));
            captura(`marcha-${nombre}-${++k}`);
            fin = !st.on;
          }
          const voz = await js(`return window.__voz.splice(0);`);
          log('  Dicho en voz alta:', voz.length ? '\n    ' + voz.join('\n    ') : 'nada');
          await js(`const b = document.getElementById('rideStop'); if (b && b.offsetParent) b.click(); return true;`);
          await sleep(2500); captura(`marcha-${nombre}-parado`);
        };
        await ruta(null, 'Getxo', 'getxo', 150);
        await ruta('Madrid', 'A Coruña', 'coruna', 75);
        log('Pantalla encendida (Wake Lock):', JSON.stringify(await js(`return window.__wl;`)));
      }

      // ---------- Cielo de día (18/12/2026): tarjeta en Cielo y visor de los montes ----------
      // El simulador no tiene brújula ni cámara: para ver los nombres de los montes «apuntando», se mandan a la página
      // eventos de orientación como los de un iPhone de pie mirando hacia Gorbeia (sureste desde Leioa). (Safari no deja
      // crear DeviceOrientationEvent: «Illegal constructor»; se manda un Event con alpha, beta y gamma puestos)
      if (PRUEBAS.includes('diurno')) {
        log('\n== Cielo de día ==');
        await js(`document.querySelector('button[data-tab="cielo"]').click(); return true;`);
        await sleep(6000);
        if (await cerrarHojas()) await sleep(1000);
        let card = null;
        for (let i = 0; i < 20; i++) {
          card = await js(`const c = document.getElementById('dayCard'); if (!c || c.hidden) return null; c.scrollIntoView(); const t = document.getElementById('daySky');
            return { texto: t.innerText.slice(0, 1200), montes: [...t.querySelectorAll('.dsk-pk')].map(x => x.innerText.replace(/\\n/g, ' · ')), buscando: /Buscando/.test(t.innerText) };`);
          if (card && !card.buscando) break;
          await sleep(1500);
        }
        log('Tarjeta:', JSON.stringify(card, null, 1));
        const hz = await jsa(`const done = arguments[arguments.length - 1]; fetch('https://celaje.app/horizonte?lat=43.325&lon=-2.99').then(r => r.json()).then(j => done({ ok: true, n: j.a.length, h: j.h }), e => done({ ok: false, e: String(e) }));`);
        log('Horizonte desde la web (CORS):', JSON.stringify(hz));
        await sleep(1500); captura('diurno-tarjeta'); await shotWeb('diurno-tarjeta');
        await js(`window.scrollBy(0, 500); return true;`); await sleep(1200); captura('diurno-tarjeta-2');
        await js(`document.getElementById('dayCam').click(); return true;`);
        await sleep(5000); captura('diurno-visor-plano'); await shotWeb('diurno-visor-plano');
        const ayuda = await js(`return (document.getElementById('skyHelp') || {}).textContent;`);
        log('Ayuda del visor:', ayuda);
        // iPhone de pie (beta 90) mirando al sureste (153°: Gorbeia) y luego un poco hacia arriba (al Sol)
        for (const [nombre, alpha, beta] of [['gorbeia', 207, 90], ['sol', 180, 115], ['oeste', 90, 92]]) {
          await js(`document.body.click(); return true;`);
          const t0 = Date.now();
          while (Date.now() - t0 < 2500) {
            await js(`for (const t of ['deviceorientation', 'deviceorientationabsolute']) { const e = new Event(t); for (const [k, v] of Object.entries({ alpha: arguments[0], beta: arguments[1], gamma: 0, absolute: false })) Object.defineProperty(e, k, { value: v }); window.dispatchEvent(e); } return true;`, [alpha, beta]);
            await sleep(120);
          }
          await sleep(800); captura('diurno-apuntando-' + nombre); await shotWeb('diurno-apuntando-' + nombre);
          log('Apuntando', nombre, '→', await js(`return (document.getElementById('skyHelp') || {}).textContent.slice(0, 160);`));
        }
        await js(`const b = document.getElementById('skyFull'); if (b) b.click(); return true;`);
        await sleep(1500); captura('diurno-cerrado');
      }

      const errs = await js(`return window.__err || [];`);
      log('\nErrores de JavaScript durante la prueba:', errs.length ? '\n  ' + errs.join('\n  ') : 'ninguno');
    } catch (e) { log('Fallo durante la prueba:', e.message); captura('fallo'); }
    try { await wd('DELETE', `/session/${sid}`); } catch { }
  }
  drv.kill();
}

// ---------- 3) Otros navegadores: la mini app (navegador/) con el motor de Safari y el agente de cada navegador ----------
// En el simulador no hay App Store: Chrome, Edge o Firefox no se pueden instalar. Lo que cambia para la web es cómo se
// presenta cada uno (agente de usuario), así que se ve lo que la web enseña en cada uno: portada → ficha → guía.
if (PRUEBAS.includes('navegadores')) {
  log('\n== Otros navegadores (mini app con el motor de Safari) ==');
  const app = 'build/Navegador.app';
  fs.mkdirSync(app, { recursive: true });
  const ok = sh('xcrun --sdk iphonesimulator swiftc -parse-as-library -target arm64-apple-ios17.0-simulator -O navegador/App.swift -o build/Navegador.app/Navegador') !== null;
  fs.copyFileSync('navegador/Info.plist', `${app}/Info.plist`);
  sh(`codesign -s - --force "${app}"`);
  if (!ok || sh(`xcrun simctl install "${UDID}" "${app}"`) === null) log('No se pudo compilar o instalar la mini app');
  else {
    const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
    const NAVS = [
      ['chrome', `${IOS} CriOS/143.0.7499.108 Mobile/15E148 Safari/604.1`],
      ['edge', `${IOS} EdgiOS/143.0.3650.75 Version/26.0 Mobile/15E148 Safari/605.1.15`],
      ['firefox', `${IOS} FxiOS/146.0 Mobile/15E148 Safari/605.1.15`],
      ['duckduckgo', `${IOS} Version/26.0 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15`],
      ['opera', `${IOS} Version/26.0 Mobile/15E148 OPT/5.6.0 Safari/604.1`],
      ['instagram', `${IOS} Mobile/15E148 Instagram 410.0.0.0 (iPhone18,1; iOS 26_5; es_ES; es; scale=3.00; 1206x2622)`]
    ];
    const portada = new globalThis.URL(URL).origin + '/';
    const lanzar = (ua, url, tocar) => {
      try { execFileSync('xcrun', ['simctl', 'launch', '--terminate-running-process', UDID, 'es.celaje.pruebas.navegador', '-ua', ua, '-url', url, '-tocar', tocar], { stdio: 'ignore' }); return true; }
      catch (e) { log('  no se pudo abrir la mini app:', e.message.slice(0, 200)); return false; }
    };
    for (const [nombre, ua] of NAVS) {
      log('-', nombre);
      if (lanzar(ua, portada, '')) { await sleep(16000); captura(`${nombre}-1-portada`); }
      if (lanzar(ua, portada, '#bIphone')) { await sleep(20000); captura(`${nombre}-2-ficha`); }
      if (lanzar(ua, portada, '#bIphone;.wf-instalar')) { await sleep(26000); captura(`${nombre}-3-guia`); }
    }
    sh(`xcrun simctl terminate "${UDID}" es.celaje.pruebas.navegador`, true);
  }
}

// ---------- 4) Instalada: «Añadir a pantalla de inicio» de verdad, con Appium (toca los botones del propio iPhone) ----------
// Safari → Compartir → Añadir a pantalla de inicio (con «Abrir como app web») → Añadir → abrir el icono de Celaje.
// Se guarda lo que hay en pantalla en cada paso (pantalla-*.xml) para ver cómo se llaman los botones si algo falla.
if (PRUEBAS.includes('instalada') || PRUEBAS.includes('altavoz') || PRUEBAS.includes('cabecera') || PRUEBAS.includes('fichas') || PRUEBAS.includes('tarjetas') || PRUEBAS.includes('planes') || PRUEBAS.includes('gesto') || PRUEBAS.includes('sitios') || PRUEBAS.includes('alertas') || PRUEBAS.includes('listas') || PRUEBAS.includes('mapas')) {
  log('\n== Appium ==');
  sh('npm install -g appium@latest > /dev/null 2>&1');
  sh('appium driver install xcuitest > /dev/null 2>&1');
  const apLog = fs.openSync(`${OUT}/appium.log`, 'w');
  const ap = spawn('appium', ['--port', '4723', '--log-level', 'info'], { stdio: ['ignore', apLog, apLog] });
  let apOk = false;
  for (let i = 0; i < 60 && !apOk; i++) { await sleep(2000); try { apOk = (await fetch('http://127.0.0.1:4723/status')).ok; } catch { } }
  log('Appium:', apOk ? 'listo' : 'NO arranca (ver appium.log)');
  // (con node:http y sin límite de tiempo: fetch corta a los 5 min y la primera sesión tarda más, compilando
  // WebDriverAgent; así falló el 05/12)
  const A = (method, path, body) => new Promise((res, rej) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: '127.0.0.1', port: 4723, path, method, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, r => {
      let t = ''; r.setEncoding('utf8'); r.on('data', c => t += c);
      r.on('end', () => { let j = {}; try { j = JSON.parse(t); } catch { } if (r.statusCode >= 400) rej(new Error(`${method} ${path}: ${r.statusCode} ${t.slice(0, 300)}`)); else res(j.value); });
    });
    req.setTimeout(0); req.on('error', rej);
    if (data) req.write(data);
    req.end();
  });
  let s = null;
  if (apOk) {
    await abrir(URL); await sleep(15000);
    try {
      log('Creando la sesión (la primera vez compila WebDriverAgent, varios minutos)…');
      const v = await A('POST', '/session', { capabilities: { alwaysMatch: {
        platformName: 'iOS', 'appium:automationName': 'XCUITest', 'appium:udid': UDID, 'appium:bundleId': 'com.apple.mobilesafari',
        'appium:platformVersion': ver(RT).join('.'), 'appium:deviceName': DISP,
        // (sin ventana, como el resto: si no, Appium reinicia el simulador para enseñarlo y se le acaba el tiempo)
        'appium:isHeadless': true, 'appium:simulatorStartupTimeout': 300000,
        'appium:includeSafariInWebviews': true, 'appium:webviewConnectTimeout': 60000,
        'appium:noReset': true, 'appium:newCommandTimeout': 900, 'appium:wdaLaunchTimeout': 900000, 'appium:wdaConnectionTimeout': 900000
      } } });
      s = v.sessionId || v.sessionId; log('Sesión de Appium:', s);
    } catch (e) { log('No se pudo abrir la sesión de Appium:', e.message); }
  }
  // El altavoz de las tarjetas con toques de verdad (28/12/2026): los de safaridriver no levantan el dedo (tampoco abren la
  // campana) y Safari no deja hablar sin un toque. Aquí toca XCUITest y la página se lee por el contexto web.
  if (s && (PRUEBAS.includes('altavoz') || PRUEBAS.includes('cabecera') || PRUEBAS.includes('fichas') || PRUEBAS.includes('tarjetas') || PRUEBAS.includes('planes') || PRUEBAS.includes('gesto') || PRUEBAS.includes('sitios') || PRUEBAS.includes('alertas') || PRUEBAS.includes('listas') || PRUEBAS.includes('mapas'))) {
    log('\n== El altavoz, con toques de verdad ==');
    const ctx = name => A('POST', `/session/${s}/context`, { name });
    const ex = (script, args = []) => A('POST', `/session/${s}/execute/sync`, { script, args });
    try {
      let web = null;
      for (let i = 0; i < 12 && !web; i++) { const c = await A('GET', `/session/${s}/contexts`); web = c.find(x => /WEBVIEW/.test(x)); if (!web) { log('  contextos:', JSON.stringify(c)); await sleep(5000); } }
      if (!web) throw new Error('no hay contexto web');
      const js = async (code, args) => { await ctx(web); try { return await ex(code, args); } catch (e) { if (!/unexpected alert|modal dialog/i.test(e.message)) throw e; log('  (aviso de Safari: se acepta)'); await ctx('NATIVE_APP'); await ex('mobile: alert', [{ action: 'accept' }]).catch(() => {}); await sleep(1500); await ctx(web); return ex(code, args); } };
      const toque = async (x, y) => { await ctx('NATIVE_APP'); await ex('mobile: tap', [{ x, y }]); };
      await js("try { localStorage.setItem('celaje.webInstalar', String(Date.now())); } catch (e) {} location.reload(); return true;"); await sleep(15000);
      await js(`const pos = { coords: { latitude: ${LAT}, longitude: ${LON}, accuracy: 20, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() };
        const g = navigator.geolocation; g.getCurrentPosition = ok => setTimeout(() => ok(pos), 300); g.watchPosition = ok => { setTimeout(() => ok(pos), 300); return 1; }; g.clearWatch = () => {}; return true;`);
      // (el botón de la ubicación puede tardar en salir si el Mac va lento: se espera hasta un minuto)
      let ub = false; for (let k = 0; k < 20 && !ub; k++) { ub = await js("const b = document.querySelector('.wu-ok'); if (b) b.click(); return !!b;"); if (!ub) await sleep(3000); }
      log('ubicación:', ub ? 'pulsada' : 'no la ha pedido');
      // (29/12/2026) Si aun así sale la pregunta del propio iPhone, se acepta; y el consejo de Safari encima del «···», se cierra
      const nativo = async nombre => { await ctx('NATIVE_APP'); try { const els = await A('POST', `/session/${s}/elements`, { using: '-ios predicate string', value: `label == '${nombre}' OR name == '${nombre}'` }); if (!els.length) return false; await A('POST', `/session/${s}/element/${Object.values(els[0])[0]}/click`, {}); return true; } catch { return false; } };
      for (let k = 0; k < 4; k++) { await sleep(3000); if (await nativo('Permitir')) { log('permiso del iPhone: aceptado'); break; } }
      if (await nativo('xmark.circle.fill')) log('consejo de Safari: cerrado');
      for (let k = 0; k < 20 && !await js("return !!document.querySelector('#hourly .hitem');"); k++) await sleep(3000);
      log('previsión:', await js("return !!document.querySelector('#hourly .hitem') && document.getElementById('placeText').textContent;")); await sleep(5000);
      const cerrar = () => js("let n = 0; for (const b of document.querySelectorAll('.sheet:not([hidden]) [data-close]')) if (b.offsetParent) { b.click(); n++; } for (const b of document.querySelectorAll('.cw-box')) b.remove(); return n;");
      for (let k = 0; k < 3; k++) { if (!await cerrar()) break; await sleep(1200); }
      await js(`window.__err = []; addEventListener('error', e => window.__err.push(String(e.message))); window.__voz = []; window.__toques = [];
        for (const e of ['touchstart', 'touchend', 'touchcancel', 'click']) document.addEventListener(e, x => window.__toques.push(e + ':' + (x.target.closest('.card-voz') ? 'ALTAVOZ' : x.target.tagName)), true);
        const sp = speechSynthesis.speak.bind(speechSynthesis);
        speechSynthesis.speak = u => { const x = { texto: u.text, voz: u.voice && u.voice.name }; window.__voz.push(x); const t0 = performance.now();
          for (const e of ['start', 'end', 'error']) u.addEventListener(e, ev => { x[e] = Math.round(performance.now() - t0) + (ev.error ? ' ' + ev.error : ''); }); return sp(u); };
        return true;`);
      // Dónde empieza la página dentro de la pantalla: un toque de medida, que la página se come sin hacer nada
      await js(`window.__cal = null; const h = e => { if (e.type === 'touchstart') window.__cal = [e.touches[0].clientX, e.touches[0].clientY]; e.preventDefault(); e.stopImmediatePropagation(); };
        window.__calOff = () => { for (const e of ['touchstart', 'touchend', 'click']) window.removeEventListener(e, h, true); };
        for (const e of ['touchstart', 'touchend', 'click']) window.addEventListener(e, h, { capture: true, passive: false }); return true;`);
      let cal = null; for (let k = 0; k < 3 && !cal; k++) { await toque(200, 420); await sleep(1500 + k * 1500); cal = await js('return window.__cal;'); if (!cal) { log('toque de medida sin llegar', k + 1); await nativo('Permitir'); } }
      await js('window.__calOff(); return true;'); log('toque de medida en 200,420 → la página lo ve en', JSON.stringify(cal));
      if (!cal && !PRUEBAS.includes('tarjetas')) throw new Error('el toque de medida no llegó a la página');
      const dx = cal ? 200 - cal[0] : 0, dy = cal ? 420 - cal[1] : 0;
      const tocaSel = async sel => { const r = await js('const r = document.querySelector(arguments[0]).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height];', [sel]); await toque(Math.round(r[0] + dx), Math.round(r[1] + dy)); };
      const estado = async () => JSON.parse(await js("const a = window.__toques.join(' '); window.__toques = []; return JSON.stringify({ toques: a, veces: window.__voz.length, ultima: window.__voz[window.__voz.length - 1] || null, encendidos: [...document.querySelectorAll('.card-voz.on')].map(x => x.dataset.voz), hablando: speechSynthesis.speaking, ventana: !document.getElementById('parteSheet').hidden, plegadas: [...document.querySelectorAll('.card.folded')].map(x => x.id) });"));
      const ver1 = async (n, e) => log(n + ':', JSON.stringify(e || await estado()));
      const poner = async (que, tab) => { await js('document.querySelector(\'button[data-tab="\' + arguments[0] + \'"]\').click(); return true;', [tab]); await sleep(2000);
        await js('const c = document.querySelector(\'[data-voz="\' + arguments[0] + \'"]\').closest(".card"); if (c.classList.contains("folded")) c.querySelector(".card-title").click(); c.querySelector("[data-voz]").scrollIntoView({ block: "center" }); return true;', [que]); await sleep(1800); };
      const V = q => `[data-voz="${q}"]`;
      await estado();
      if (!PRUEBAS.every(p => p === 'tarjetas' || p === 'planes' || p === 'gesto' || p === 'sitios' || p === 'alertas' || p === 'listas' || p === 'mapas')) { await poner('dia', 'hoy'); log('control antes:', await js("const b = document.getElementById('btnAlerts'), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return JSON.stringify({ x: r.x, y: r.y, suyo: !!e && b.contains(e), encima: e && (e.id || e.tagName), scroll: scrollY });")); await tocaSel('#btnAlerts'); await sleep(1500); log('control toques:', await js("return window.__toques.join(' ') || '(ninguno)';")); log('control · la campana abre:', await js("return [...document.querySelectorAll('.sheet:not([hidden])')].map(x => x.id).join(',') || document.elementFromPoint(200, 300).className;")); captura('campana'); await cerrar(); await sleep(1000); await estado(); }
      // El altavoz de la ficha de un monte y de una playa (28/12/2026): lee entero, y al volver a tocar se calla
      if (PRUEBAS.includes('fichas')) for (const [n, tab, fila, boton] of [['monte', 'monte', '#peakList .srf[data-pk]:not([data-pk^="?"])', '#peak .voz-f'], ['playa', 'mar', '#surf .srf[data-beach]', '#srfDetail .voz-f']]) {
        try {
          await js('document.querySelector(\'button[data-tab="\' + arguments[0] + \'"]\').click(); return true;', [tab]); await sleep(6000);
          { const t0 = Date.now(); while (Date.now() - t0 < 90000 && !await js('return !!document.querySelector(arguments[0]);', [fila])) await sleep(1500); log(n, 'la lista sale a los', Math.round((Date.now() - t0) / 1000) + 6, 's'); }
          await js('const r = document.querySelector(arguments[0]); r.closest(".card").classList.remove("folded"); if (!document.querySelector(arguments[1]) || document.querySelector(arguments[1]).closest("[hidden]")) r.click(); return true;', [fila, boton]);
          for (let k = 0; k < 10 && !await js('const b = document.querySelector(arguments[0]); return !!b && !b.closest("[hidden]");', [boton]); k++) await sleep(1500);
          await sleep(4000); await js('document.querySelector(arguments[0]).scrollIntoView({ block: "center" }); return true;', [boton]); await sleep(1800);
          const est = async () => JSON.parse(await js('const b = document.querySelector(arguments[0]); return JSON.stringify({ on: b.classList.contains("on"), hablando: speechSynthesis.speaking, veces: window.__voz.length, ultima: window.__voz[window.__voz.length - 1] || null });', [boton]));
          await tocaSel(boton); await sleep(2500); log(n, 'a los 2,5 s:', JSON.stringify(await est())); captura('ficha-' + n);
          let e; for (let k = 0; k < 40; k++) { e = await est(); if (!e.on) break; await sleep(1500); } log(n, 'al acabar:', JSON.stringify({ on: e.on, hablando: e.hablando, start: e.ultima && e.ultima.start, end: e.ultima && e.ultima.end }));
          for (let v = 1; v <= 3; v++) { // tres veces, con lo que pasa en cada toque
            await tocaSel(boton); await sleep(2500); const a = await est(); await tocaSel(boton); await sleep(1500); e = await est();
            log(n, 'parar', v + ':', JSON.stringify({ hablaba: a.on && a.hablando, veces: [a.veces, e.veces], callado: !e.on && !e.hablando }), await js("return JSON.stringify(window.__voz.slice(-2).map(x => ({ start: x.start, end: x.end, error: x.error }))) + ' toques ' + (window.__toques || []).splice(0).join(' ');"));
          }
        } catch (e) { log(n, 'falló:', e.message.slice(0, 300)); captura('ficha-fallo-' + n); }
      }
      // El apartado de la orilla en la ficha de la playa (31/12/2026): se abre playa por playa hasta dar con dos que lo tengan
      if (PRUEBAS.includes('fichas')) try {
        await js('document.querySelector(\'button[data-tab="mar"]\').click(); return true;'); await sleep(3000); let vistas = 0; for (let k = 0; k < 40 && !await js('return !!document.querySelector("#surf .srf[data-beach]");'); k++) await sleep(1500);
        for (let k = 0; k < 12 && vistas < 2; k++) {
          const n = await js('const b = document.querySelectorAll("#surf .srf[data-beach]")[arguments[0]]; if (!b) return null; const d = document.getElementById("srfDetail"); if (d.hidden || b.nextElementSibling !== d) b.click(); return b.innerText.split("\\n")[0];', [k]); if (!n) break; await sleep(2500);
          for (let q = 0; q < 6 && !await js('return !!document.getElementById("srfOrilla");'); q++) await sleep(1500);
          const o = await js('const o = document.getElementById("srfOrilla"); if (!o) return null; o.scrollIntoView({ block: "center" }); return JSON.stringify({ texto: o.innerText.replace(/\\s+/g, " "), cabe: o.scrollWidth <= o.clientWidth });');
          log('orilla', n + ':', o || 'sin apartado'); if (o) { await sleep(1200); captura('orilla-' + ++vistas); }
        }
      } catch (e) { log('orilla falló:', e.message.slice(0, 300)); }
      // Listas largas (01/01/2027): 15 filas, «Mostrar más» y «Mostrar menos», con toques de verdad
      if (PRUEBAS.includes('listas')) for (const [k, tab, fila] of [['surf', 'mar', '#surf .srf[data-beach]'], ['peak', 'monte', '#peakList .srf[data-pk]:not(.pk-search)'], ['cam', 'camaras', '#camList > .cam-row']]) {
        try {
          await js('document.querySelector(\'button[data-tab="\' + arguments[0] + \'"]\').click(); return true;', [tab]);
          for (let q = 0; q < 40 && !await js('return !!document.querySelector(arguments[0]);', [fila]); q++) await sleep(1500); await sleep(3000);
          const ver = () => js('const b = document.querySelector("[data-lista=" + arguments[0] + "]"), r = b && b.getBoundingClientRect(); return JSON.stringify({ filas: [...document.querySelectorAll(arguments[1])].filter(x => !x.hidden).length, botones: [...document.querySelectorAll("[data-lista=" + arguments[0] + "]")].map(x => x.innerText), aLaVista: !!r && r.top > 0 && r.bottom < innerHeight, ancho: document.documentElement.scrollWidth <= innerWidth });', [k, fila]);
          await js('document.querySelector(arguments[0]).closest(".card").classList.remove("folded"); return true;', [fila]);
          log('lista', k, 'al entrar:', await ver());
          for (const [nombre, mas] of [['más', 1], ['menos', 0]]) {
            const b = '[data-lista=' + k + '][data-mas="' + mas + '"]'; if (!await js('const b = document.querySelector(arguments[0]); if (b) b.scrollIntoView({ block: "center" }); return !!b;', [b])) { log('lista', k, 'sin botón', nombre); continue; }
            await sleep(1500); if (mas) captura('lista-' + k); await tocaSel(b); await sleep(2000); log('lista', k, nombre + ':', await ver());
          }
        } catch (e) { log('lista', k, 'falló:', e.message.slice(0, 300)); captura('lista-fallo-' + k); }
      }
      // Mapas (01/01/2027): al arrastrar y al pellizcar se ve mapa alrededor (foto a mitad del gesto), y al soltar se quita
      if (PRUEBAS.includes('mapas')) {
        await js(`window.__f = null; new MutationObserver(() => { const c = document.querySelector('.map-fondo canvas'); if (!c) return; requestAnimationFrame(() => { try { const q = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; window.__f = { lienzo: c.width + 'x' + c.height, pintado: q[3] > 0, mueve: c.style.transform, borde: document.querySelectorAll('canvas.map-borde').length }; } catch (e) { window.__f = { error: String(e) }; } }); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] }); return true;`);
        for (const [n, tab, id, full] of [['observacion', 'mapa', 'radarCanvas', 'radarFull'], ['prediccion', 'mapa', 'wxCanvas', 'wxFull'], ['camaras', 'camaras', 'camMap', 'camFull']]) try {
          await js('document.querySelector(\'button[data-tab="\' + arguments[0] + \'"]\').click(); return true;', [tab]); await sleep(3000);
          await js('const c = document.getElementById(arguments[0]); c.closest(".card").classList.remove("folded"); c.scrollIntoView({ block: "center" }); return true;', [id]); await sleep(9000);
          await js('document.getElementById(arguments[0]).click(); return true;', [full]); await sleep(6000);
          const r = await js('const r = document.getElementById(arguments[0]).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];', [id]), X = Math.round(r[0] + dx), Y = Math.round(r[1] + dy);
          const dedos = l => ({ actions: l.map(([x0, y0, x1, y1], i) => ({ type: 'pointer', id: 'd' + i, parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: X + x0, y: Y + y0 }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', duration: 500, x: X + x1, y: Y + y1 }, { type: 'pause', duration: 4000 }, { type: 'pointerUp', button: 0 }] })) });
          for (const [g, l] of [['arrastrar', [[100, 0, -100, 30]]], ['alejar', [[-120, -120, -40, -40], [120, 120, 40, 40]]]]) {
            await js('window.__f = null; return true;'); await ctx('NATIVE_APP');
            const p = A('POST', `/session/${s}/actions`, dedos(l)); await sleep(2800); captura('mapa-' + n + '-' + g); await p; await sleep(4500);
            log('mapa', n, g + ':', await js("return JSON.stringify(window.__f) + ' · al soltar quedan ' + document.querySelectorAll('.map-fondo, canvas.map-borde').length;"));
          }
          // Un globo a pantalla completa: su número y el de la lista, 3 filas a la vista y el resto al desplazar
          if (n !== 'prediccion') {
            const obs = n === 'observacion', SEL = obs ? '#radarCamSel' : '#camSel', caja = t => t.split('#camSel').join(SEL);
            if (obs) { await js("const b = document.querySelector('#obsLayers [data-obs=cams]'); if (!b.classList.contains('on')) b.click(); return true;"); await sleep(8000); }
            const g = await js("const R = document.getElementById('" + id + "').getBoundingClientRect(), l = [...document.querySelectorAll('" + (obs ? '#radarCams' : '#camIcons') + " .cam-grp')].map(b => { const q = b.getBoundingClientRect(); return [+b.textContent, q.x + q.width / 2, q.y + q.height / 2]; }).filter(q => q[0] >= 4 && q[2] > R.top + 120 && q[2] < R.bottom - 60 && q[1] > 60 && q[1] < innerWidth - 30).sort((a, b) => a[0] - b[0]); return l[0] || null;");
            if (g) { await toque(Math.round(g[1] + dx), Math.round(g[2] + dy)); await sleep(9000);
              log(n, 'globo de', g[0], '→', await js(caja("const g = document.querySelector('#camSel .cam-grplist'); if (!g) return 'sin lista'; const R = g.getBoundingClientRect(), a = [...g.querySelectorAll('.cam-row')].filter(r => { const q = r.getBoundingClientRect(); return q.top >= R.top - 2 && q.bottom <= R.bottom + 2; }).length, b = document.querySelector('#camSel .cam-sel-b').getBoundingClientRect(); return document.querySelector('#camSel b').textContent + ' · a la vista ' + a + ' · filas ' + g.querySelectorAll('.cam-row').length + ' · pie entero ' + (b.bottom <= innerHeight);"))); captura('globo-lista-' + n);
              const p = await js(caja("const R = document.querySelector('#camSel .cam-grplist').getBoundingClientRect(); return [R.x + R.width / 2, R.y, R.height];")), X = Math.round(p[0] + dx), Y = p[1] + dy;
              await ctx('NATIVE_APP'); await ex('mobile: dragFromToForDuration', [{ duration: 0.1, fromX: X, fromY: Math.round(Y + p[2] * .85), toX: X, toY: Math.round(Y + p[2] * .15) }]); await sleep(1500);
              log('  al desplazar:', await js(caja("return document.querySelector('#camSel .cam-grplist').scrollTop;"))); captura('globo-abajo-' + n);
              // Plegar y desplegar con la flecha
              for (const q of ['plegar', 'desplegar']) { const f = await js(caja("const r = document.querySelector('#camSel .cam-fold').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];")); await toque(Math.round(f[0] + dx), Math.round(f[1] + dy)); await sleep(1500);
                log('  ' + q + ':', await js(caja("const g = document.querySelector('#camSel .cam-grpbox'); return (g.classList.contains('plegada') ? 'plegada' : 'abierta') + ' alto ' + Math.round(g.getBoundingClientRect().height) + ' desplazada ' + Math.round(g.querySelector('.cam-grplist').scrollTop);"))); captura('globo-' + q + '-' + n); } } else log('globo: ninguno a mano');
          }
          // La flecha de la ficha de una cámara suelta y la fila «Leyenda»
          const centro = sel => js("const e = document.querySelector('" + sel + "'); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null;");
          const toca = async sel => { const c = await centro(sel); if (!c) return false; await toque(Math.round(c[0] + dx), Math.round(c[1] + dy)); await sleep(2000); return true; };
          // El botón de rayitas: deja el mapa y las capas, y otro toque lo devuelve todo
          if (n !== 'camaras') for (const q of ['quitar', 'poner']) { log(n, 'rayitas', q + ':', await toca('#wxFs .fs-legbtn'), await js("const h = s => Math.round(document.querySelector(s)?.getBoundingClientRect().height || 0); return 'mapa ' + h('#" + id + "') + ' capas ' + h('#wxFs .wx-layers') + ' play ' + h('#wxFs .rctrl') + ' zona ' + h('#wxFs .wx-view') + ' fila ' + h('#wxFs .leg-fold');")); captura('rayitas-' + q + '-' + n); }
          if (n === 'prediccion') for (const q of ['plegar', 'desplegar']) { log('leyenda', q + ':', await toca('.leg-fold'), await js("const h = i => Math.round(document.getElementById(i).getBoundingClientRect().height); return 'mapa ' + h('wxCanvas') + ' leyenda ' + h('wxLegend');")); captura('leyenda-' + q); }
          else {
            const SEL = n === 'observacion' ? '#radarCamSel' : '#camSel';
            await js("const b = document.querySelector('" + SEL + " .cam-grpbox > .cam-sel-b > .cam-x'); if (b) b.click(); return true;"); await sleep(1500);
            const p = await js("const R = document.getElementById('" + id + "').getBoundingClientRect(), l = [...document.querySelectorAll('" + (n === 'observacion' ? '#radarCams' : '#camIcons') + " .cam-pin')].map(b => { const q = b.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; }).filter(q => q[1] > R.top + 100 && q[1] < R.bottom - 60 && q[0] > 60 && q[0] < innerWidth - 30); return l[0] || null;");
            if (p) { await toque(Math.round(p[0] + dx), Math.round(p[1] + dy)); await sleep(6000);
              const est = () => js("const g = document.querySelector('" + SEL + " .cam-sel'); return g ? (g.classList.contains('plegada') ? 'plegada' : 'abierta') + ' alto ' + Math.round(g.getBoundingClientRect().height) + ' «' + g.querySelector('.cam-sel-t b').textContent + '»' : 'sin ficha';");
              log(n, 'suelta:', await est()); captura('suelta-' + n); await toca(SEL + ' .cam-fold'); log('  plegar:', await est()); captura('suelta-plegada-' + n); await toca(SEL + ' .cam-fold'); log('  desplegar:', await est());
            } else log(n, 'ninguna cámara suelta a mano'); }
          await js('document.getElementById(arguments[0]).click(); return true;', [full]); await sleep(1500);
        } catch (e) { log('mapa', n, 'falló:', e.message.slice(0, 300)); captura('mapa-fallo-' + n); }
      }
      // Compartir una tarjeta como imagen (29/12/2026): la imagen que dibuja Safari, junto a la tarjeta de verdad
      if (PRUEBAS.includes('tarjetas')) {
        // Todas las tarjetas con botón de compartir, pestaña a pestaña
        for (const tab of ['hoy', 'dias', 'mar', 'monte', 'mapa', 'cielo', 'viaje', 'hogar']) {
          await js('const b = document.querySelector(\'button[data-tab="\' + arguments[0] + \'"]\'); if (b) b.click(); return true;', [tab]); await sleep(['mar', 'monte', 'mapa'].includes(tab) ? 9000 : 3000);
          await js('document.querySelectorAll(".tab > .card.folded").forEach(c => { if (c.offsetParent) c.querySelector(".card-title").click(); }); return true;'); await sleep(tab === 'mapa' ? 12000 : 3000);
          const ids = await js('return [...document.querySelectorAll(".tab > .card[id]")].filter(c => c.offsetParent && c.querySelector(":scope > .card-title .card-share:not(.card-voz)")).map(c => c.id);');
          log('—', tab + ':', ids.join(' '));
          for (const card of ids)
          try {
            await js('const c = document.getElementById(arguments[0]); if (c.classList.contains("folded")) c.querySelector(".card-title").click(); c.scrollIntoView({ block: "start" }); return true;', [card]); await sleep(1200); captura('tarjeta-' + card);
            await js(`window.__t = null; const c = document.getElementById(arguments[0]), t0 = performance.now();
              window.celajeTarjeta(c, document.getElementById('placeText').textContent).then(v => { const d = v.toDataURL('image/jpeg', .9); window.__t = { ms: Math.round(performance.now() - t0), w: v.width, h: v.height, d }; }, e => { window.__t = { error: String(e && e.stack || e) }; }); return true;`, [card]);
            let e = null; for (let k = 0; k < 30 && !e; k++) { await sleep(1000); e = await js('return window.__t && JSON.stringify({ ms: window.__t.ms, w: window.__t.w, h: window.__t.h, error: window.__t.error, n: (window.__t.d || "").length });'); }
            log(card, e || 'sin respuesta en 30 s'); const x = e && JSON.parse(e); if (!x || !x.n) continue;
            let d = ''; while (d.length < x.n) { const p = await js('return window.__t.d.substr(arguments[0], 200000);', [d.length]); if (!p) break; d += p; }
            fs.writeFileSync(`${OUT}/imagen-${card}.jpg`, Buffer.from(d.split(',')[1], 'base64'));
          } catch (e) { log(card, 'falló:', e.message.slice(0, 300)); }
        }
        // Con un toque de verdad: ¿se abre el menú de compartir del iPhone?
        await js('document.querySelector(\'button[data-tab="hoy"]\').click(); return true;'); await sleep(2000);
        await js('document.getElementById("hourlyCard").scrollIntoView({ block: "center" }); return true;'); await sleep(1500);
        await js(`window.__sh = []; const T0 = performance.now(), nota = x => window.__sh.push(Math.round(performance.now() - T0) + ' ' + x);
          const o = navigator.share.bind(navigator); navigator.share = d => { nota('share llamado, activo=' + (navigator.userActivation && navigator.userActivation.isActive) + ' ficheros=' + (d.files || []).length); return o(d).then(v => { nota('share bien'); return v; }, e => { nota('share ' + e.name + ': ' + e.message); throw e; }); };
          const ce = console.error; console.error = (...a) => { nota('error ' + a.map(x => x && x.stack || String(x)).join(' ').slice(0, 300)); ce(...a); };
          for (const e of ['touchstart', 'touchend', 'click']) document.addEventListener(e, x => nota(e + ' ' + (x.target.closest('.card-share') ? 'COMPARTIR' : x.target.id || x.target.tagName)), true); return true;`);
        const punto2 = await js('const b = document.querySelector("#hourlyCard .card-share:not(.card-voz)"), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return JSON.stringify({ x: r.x, y: r.y, suyo: !!e && b.contains(e), encima: e && (e.id || e.className.baseVal || e.className || e.tagName), puede: !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob(["x"])], "a.jpg", { type: "image/jpeg" })] })) });');
        log('botón de compartir:', punto2); await tocaSel('#hourlyCard .card-share:not(.card-voz)'); await sleep(4000); captura('compartir-tarjeta'); await sleep(12000); captura('compartir-tarjeta-16s');
        log('qué ha pasado:', await js('return JSON.stringify(window.__sh);'));
        log('botón de reserva a la vista:', await js('return !!document.querySelector(".web-share-btn");'), '· aviso de fallo:', await js('return !!document.querySelector(".share-toast");'));
      }
      // «Mis planes» con toques de verdad (30/12/2026): apuntar un encargo, aceptarlo y ver el plan; y los puntos de cada día
      if (PRUEBAS.includes('planes')) {
        const texto = () => js("return document.getElementById('misPlanes').innerText.replace(/\\n+/g, ' / ').slice(0, 700);");
        const pulsa = async sel => {
          if (!await js('const b = document.querySelector("#misPlanesCard " + arguments[0]); if (!b) return false; b.scrollIntoView({ block: "center" }); return true;', [sel])) { log('  NO ESTÁ', sel); return; }
          await sleep(900); await tocaSel('#misPlanesCard ' + sel); await sleep(1300);
        };
        await js('document.querySelector(\'button[data-tab="dias"]\').click(); return true;'); await sleep(4000);
        log('puntos:', await js("return [...document.querySelectorAll('#daily .drow')].map(r => r.innerText.replace(/\\s+/g, ' ')).join(' | ');")); captura('planes-dias');
        await js('const k = document.getElementById("misPlanesCard"); if (k.classList.contains("folded")) k.querySelector(".card-title").click(); k.scrollIntoView({ block: "start" }); return true;'); await sleep(1500);
        await pulsa('[data-mp-add]'); await pulsa('[data-mp-modo="busca"]'); await pulsa('[data-mp-tip="0"]'); captura('planes-formulario'); log('formulario:', await texto());
        await pulsa('[data-mp-buscar]'); log('pintar:', await texto());
        await pulsa('[data-mp-add]'); await pulsa('[data-mp-modo="busca"]'); await pulsa('[data-mp-tip="1"]'); await pulsa('[data-mp-c="desp"][data-v=""]'); await pulsa('[data-mp-c="nec"][data-v="nocalor"]'); await pulsa('[data-mp-c="nec"][data-v="seco"]');
        await pulsa('[data-mp-buscar]'); captura('planes-encargos'); log('coche:', await texto());
        await pulsa('[data-enc-vale]'); captura('planes-aceptado'); log('me vale:', await texto());
        log('ancho de más:', await js("const m = document.getElementById('misPlanes'); return m.scrollWidth - m.clientWidth;"));
      }
      // Cambiar de pestaña con el dedo (30/12/2026): que la pestaña lo siga, que vuelva, y que las filas deslizables no cambien
      if (PRUEBAS.includes('gesto') || PRUEBAS.includes('sitios')) {
        await js(`window.__g = { mov: 0, max: 0, cancel: 0 }; document.addEventListener('touchmove', () => { __g.mov++; requestAnimationFrame(() => { const p = document.querySelector('.tab:not([hidden])'); if (p) { const x = new DOMMatrix(getComputedStyle(p).transform).m41; if (Math.abs(x) > Math.abs(__g.max)) __g.max = Math.round(x); } }); }, { passive: true, capture: true });
          document.addEventListener('touchcancel', () => __g.cancel++, true); return true;`);
        const dedo = async (x0, y0, x1, y1, ms) => { await ctx('NATIVE_APP'); const acc = [{ type: 'pointerMove', duration: 0, x: Math.round(x0 + dx), y: Math.round(y0 + dy) }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', duration: ms, x: Math.round(x1 + dx), y: Math.round(y1 + dy) }, { type: 'pointerUp', button: 0 }];
          await A('POST', `/session/${s}/actions`, { actions: [{ type: 'pointer', id: 'dedo', parameters: { pointerType: 'touch' }, actions: acc }] }); await sleep(1500); };
        const cual = () => js("const p = document.querySelector('.tab:not([hidden])'), g = window.__g; window.__g = { mov: 0, max: 0, cancel: 0 }; return JSON.stringify({ pestana: p.dataset.tab, movimientos: g.mov, siguio: g.max, cancelados: g.cancel, queda: p.getAttribute('style') || 'limpia', visibles: document.querySelectorAll('.tab:not([hidden])').length, alto: Math.round(document.getElementById('scroller').scrollTop) });");
        const libre = () => js("for (let y = 160; y < 600; y += 8) { const e = document.elementFromPoint(300, y); if (!e || e.closest('#hero,#tabs,#top,input,canvas,.hscroll,.rctrl,.sky-drag,#acts,.wx-layers,.cam-filt,.srfmode')) continue; let n = e, h = false; while (n && n.id !== 'scroller') { if (n.scrollWidth > n.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(n).overflowX)) h = true; n = n.parentElement; } if (!h && n) return y; } return 0;");
        const abre = async (tab, st) => { await js("for (const b of [...document.querySelectorAll('button')]) if (b.offsetParent !== null && b.textContent.trim() === 'Ahora no') b.click(); return true;"); await js('document.querySelector(\'button[data-tab="\' + arguments[0] + \'"]\').click(); document.getElementById("scroller").scrollTop = arguments[1]; return true;', [tab, st]); await sleep(2500); };
        const prueba = async (n, x0, x1, ms, st = 500) => { await abre('dias', st); const y = await libre(); await cual(); if (!y) return log(n, 'sin sitio libre'); await dedo(x0, y, x1, y, ms); log(n + ':', await cual()); };
        if (PRUEBAS.includes('gesto')) {
        await prueba('a la izquierda', 300, 100, 300); captura('gesto-izquierda'); await prueba('a la derecha', 100, 300, 300); await prueba('corto y lento', 300, 250, 900); await prueba('corto y rápido', 300, 230, 90);
        // Vertical: desde varios sitios, y con el desplazamiento propio del iPhone (mobile: swipe) para comparar
        const alto = () => js("return Math.round(document.getElementById('scroller').scrollTop);");
        for (const [tab, st, x0, y0, x1, y1, ms] of [['dias', 500, 200, 560, 215, 260, 300], ['dias', 0, 200, 600, 200, 250, 500], ['hoy', 0, 200, 600, 200, 250, 500], ['hoy', 600, 200, 300, 200, 600, 500]]) {
          await abre(tab, st); await cual(); const a = await alto(), que = await js('const e = document.elementFromPoint(arguments[0], arguments[1]); return e && (e.closest("[id]") || e).id;', [x0, y0]); await dedo(x0, y0, x1, y1, ms); log('vertical', tab, 'sobre', que, ms + ' ms:', a, '→', await alto(), await cual());
        }
        await abre('dias', 500); const va = await alto(); await ctx('NATIVE_APP'); await ex('mobile: swipe', [{ direction: 'up' }]); await sleep(2000); log('vertical nativo:', va, '→', await alto(), await cual()); captura('gesto-vertical');
        await abre('hoy', 0); const hy = await js("const h = document.getElementById('hourly'); h.scrollIntoView({ block: 'center' }); const r = h.getBoundingClientRect(); window.__h0 = h.scrollLeft; return r.top + r.height / 2;"); await sleep(1200); await cual(); await dedo(320, hy, 120, hy, 300);
        log('fila de las horas:', await js("return window.__h0 + ' → ' + document.getElementById('hourly').scrollLeft;"), await cual()); captura('gesto-horas');
        }
        // Ubicaciones: desde la primera pestaña hacia la derecha, tocando el nombre y con la lupa
        if (PRUEBAS.includes('sitios')) {
          const hoja = () => js("const h = document.getElementById('placesSheet'); return (h.hidden ? 'cerrada' : 'ABIERTA') + ' · pestaña ' + document.querySelector('.tab:not([hidden])').dataset.tab;");
          const cierra = async () => { await js("const h = document.getElementById('placesSheet'); if (!h.hidden) h.querySelector('[data-close]').click(); return true;"); await sleep(800); };
          let y = 0; for (const st of [900, 1200, 1500, 1800, 2200, 2600, 3000]) { await abre('hoy', st); y = await libre(); if (y) break; }
          log('punto libre en Hoy:', y);
          await dedo(80, y, 280, y, 300); log('hacia la derecha en la primera:', await hoja()); captura('sitios-gesto');
          await dedo(300, 650, 100, 650, 300); log('gesto contrario:', await hoja()); captura('sitios-vuelta');
          await dedo(80, y, 130, y, 900); log('corto y lento:', await hoja()); await cierra();
          await dedo(80, y, 150, y, 90); log('corto y rápido:', await hoja()); await cierra();
          await abre('dias', 500); await tocaSel('#topName'); await sleep(1500); log('nombre de la barra:', await hoja()); await cierra();
          await abre('hoy', 0); captura('sitios-hoy'); await tocaSel('#placeText'); await sleep(1500); log('nombre grande:', await hoja()); await cierra();
          await tocaSel('#btnPlaces'); await sleep(1500); log('lupa:', await hoja()); await cierra();
        }
      }
      // Alertas por ubicación (31/12/2026): con toques de verdad, tres encendidas y la cuarta solo preparada
      if (PRUEBAS.includes('alertas')) {
        await js("const l = [['Leioa', 43.33, -2.98], ['Valencia', 39.47, -0.38], ['Jaca', 42.57, -0.55], ['Cudillero', 43.56, -6.15]].map(([name, lat, lon]) => ({ id: name, name, lat, lon, cc: 'ES', tz: 'Europe/Madrid' })); localStorage.setItem('celaje.saved', JSON.stringify(l)); localStorage.setItem('celaje.useGps', 'false'); localStorage.setItem('celaje.sel', '\"Leioa\"'); localStorage.removeItem('celaje.alerts'); location.reload(); return true;"); await sleep(15000);
        for (let k = 0; k < 3; k++) { if (!await cerrar()) break; await sleep(1200); }
        await js("window.__err = []; addEventListener('error', e => window.__err.push(String(e.message))); return true;");
        const lee = () => js("const m = document.getElementById('alertMsg'); return [...document.querySelectorAll('#alertPlace button')].map(b => b.textContent + (b.className === 'on' ? '*' : '')).join(' · ') + ' || ' + document.getElementById('alertSite').innerText.replace(/\\s+/g, ' ') + ' || ' + (m.hidden ? '' : m.textContent) + ' || ' + [...document.querySelectorAll('#alertList .al-testmsg')].map(x => x.textContent).join();");
        const pon = async sel => { await js('document.querySelector(arguments[0]).scrollIntoView({ block: "center" }); return true;', [sel]); await sleep(900); await tocaSel(sel); await sleep(1300); };
        await tocaSel('#btnAlerts'); await sleep(1500); log('al abrir:', await lee()); captura('alertas-abrir');
        await pon('#alertList .al-group'); // el primer grupo: Lluvia y viento
        for (const x of ['Leioa', 'Valencia', 'Jaca', 'Cudillero']) { await pon('[data-ap="' + x + '"]'); await pon('[data-toggle="rain"]'); log(x + ':', await lee()); }
        captura('alertas-cuarta'); await pon('[data-ap="Valencia"]'); await pon('[data-alsite]'); await pon('[data-ap="Cudillero"]'); await pon('[data-alsite]'); log('Valencia fuera, Cudillero dentro:', await lee()); captura('alertas-arriba');
        await js('document.querySelector(".al-comun").scrollIntoView({ block: "start" }); return true;'); await sleep(900); captura('alertas-comunes');
        log('guardado:', await js("const a = JSON.parse(localStorage.getItem('celaje.alerts')); return JSON.stringify(Object.entries(a.sites).map(([k, s]) => [k, s.on, !!s.rain]));"), '· ancho de más:', await js("const s = document.getElementById('alertsSheet'); return s.scrollWidth - s.clientWidth;"), '· errores:', await js('return JSON.stringify(window.__err);'));
        await cerrar();
      }
      // Los botones de la cabecera: qué recibe la página y qué se abre, arriba del todo y con la pantalla desplazada
      if (PRUEBAS.includes('cabecera')) {
        const abierto = () => js("return JSON.stringify({ hojas: [...document.querySelectorAll('.sheet:not([hidden])')].map(x => x.id), scroll: [Math.round(scrollY), Math.round((document.querySelector('.page.active, .tabpage.active, main') || document.body).scrollTop)] });");
        const punto = sel => js("const b = document.querySelector(arguments[0]), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return JSON.stringify({ caja: [r.x, r.y, r.width, r.height].map(Math.round), encima: e && (e.id || e.className.baseVal || e.className || e.tagName), esSuyo: !!e && b.contains(e), vv: [visualViewport.offsetTop, visualViewport.height, innerHeight] });", [sel]);
        await js('document.querySelector(\'button[data-tab="hoy"]\').click(); return true;'); await sleep(1500);
        for (const donde of ['desplazada', 'arriba', 'desplazada']) {
          if (donde === 'arriba') { await js('scrollTo(0, 0); return true;'); await sleep(1500); } else { await js("document.getElementById('hourlyCard').scrollIntoView({ block: 'center' }); return true;"); await sleep(1800); }
          for (const sel of ['#btnAlerts', '#btnAlerts', ...await js("return [...document.querySelectorAll('.icon-btn')].filter(b => b.offsetParent && b.id && b.id !== 'btnAlerts' && b.id !== 'btnHelp' && b.getBoundingClientRect().top < 120 && b.getBoundingClientRect().top >= 0).map(b => '#' + b.id).slice(0, 3);")]) {
            const p = await punto(sel); await js('window.__toques = []; return 1;'); await tocaSel(sel); await sleep(1800);
            log(donde, sel, p, '→', await abierto(), '·', await js("return window.__toques.join(' ') || '(ningún toque)';")); captura('cab-' + donde + sel.replace('#', '-')); await cerrar(); await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return 1;"); await sleep(1200);
          }
        }
        await js("document.getElementById('btnAlerts').click(); return true;"); await sleep(1500); log('campana, clic desde el código →', await abierto()); captura('cab-codigo'); await cerrar();
      }
      if (PRUEBAS.includes('altavoz')) for (const [que, tab] of [['dia', 'hoy'], ['dias', 'dias'], ['finde', 'dias']]) {
        await poner(que, tab); await tocaSel(V(que)); await sleep(2500); await ver1(que + ' a los 2,5 s'); captura('altavoz-' + que);
        if (que === 'dias') { await tocaSel(V(que)); await sleep(1500); await ver1('dias, tocado otra vez para parar'); continue; }
        let e; for (let k = 0; k < 45; k++) { e = await estado(); if (!e.encendidos.length) break; await sleep(1500); } await ver1(que + ' al acabar', e);
      }
      if (PRUEBAS.includes('altavoz')) { await poner('dias', 'dias'); await tocaSel(V('dias')); await sleep(2500); await js('document.querySelector(\'[data-voz="finde"]\').scrollIntoView({ block: "center" }); return true;'); await sleep(1500);
      await tocaSel(V('finde')); await sleep(2500); await ver1('de dias a finde, sin parar'); await tocaSel(V('finde')); await sleep(1500); await ver1('parado'); }
      log('Errores de la página:', await js('return JSON.stringify(window.__err);'));
    } catch (e) { log('Fallo con el altavoz:', e.message); captura('fallo-altavoz'); }
    try { await ctx('NATIVE_APP'); } catch { }
  }
  if (s && !PRUEBAS.includes('instalada')) { try { await A('DELETE', `/session/${s}`); } catch { } }
  if (s && PRUEBAS.includes('instalada')) {
    let np = 0;
    const pantalla = async nombre => { try { fs.writeFileSync(`${OUT}/pantalla-${++np}-${nombre}.xml`, await A('GET', `/session/${s}/source`)); } catch (e) { log('  (sin pantalla:', e.message.slice(0, 100) + ')'); } };
    const exec = (script, args = {}) => A('POST', `/session/${s}/execute/sync`, { script, args: [args] });
    // Tocar el primer elemento cuyo nombre/etiqueta sea uno de estos (o lo contenga, con «~» delante)
    const tocar = async (nombres, espera = 15000) => {
      const q = nombres.map(n => n.startsWith('~') ? `label CONTAINS[c] '${n.slice(1)}' OR name CONTAINS[c] '${n.slice(1)}'` : `label == '${n}' OR name == '${n}'`).join(' OR ');
      const t0 = Date.now();
      while (Date.now() - t0 < espera) {
        try {
          // (sin «visible == 1»: en iOS 26 el atributo no viene y no encontraba nada)
          const els = await A('POST', `/session/${s}/elements`, { using: '-ios predicate string', value: q });
          if (els.length) { const id = Object.values(els[0])[0]; await A('POST', `/session/${s}/element/${id}/click`, {}); log('  tocado:', nombres[0]); return true; }
        } catch { }
        await sleep(1000);
      }
      log('  NO encontrado:', nombres.join(' / ')); return false;
    };
    try {
      await pantalla('safari');
      // iOS 26: la primera vez Safari enseña un consejo encima del «···» (TipView con su xmark): cerrarlo antes
      await tocar(['xmark.circle.fill'], 3000); await sleep(1000);
      // Compartir está dentro del menú «···» (botón MoreMenuButton, «Más»)
      await tocar(['MoreMenuButton']); await sleep(2000); await pantalla('menu'); captura('menu');
      await tocar(['Compartir', 'Share', 'ShareButton']);
      await sleep(2500); await pantalla('compartir'); captura('compartir');
      if (!await tocar(['Añadir a pantalla de inicio', 'Add to Home Screen'], 6000)) {
        await exec('mobile: swipe', { direction: 'up' }); await sleep(1500);
        if (!await tocar(['Añadir a pantalla de inicio', 'Add to Home Screen'], 6000)) { await tocar(['Ver más', 'View More', '~más']); await sleep(1500); await tocar(['Añadir a pantalla de inicio', 'Add to Home Screen']); }
      }
      await sleep(2500); await pantalla('anadir'); captura('anadir');
      // El interruptor «Abrir como app web» (iOS 26): activarlo si está apagado
      try {
        const sw = await A('POST', `/session/${s}/elements`, { using: '-ios predicate string', value: "type == 'XCUIElementTypeSwitch'" });
        for (const e of sw) { const id = Object.values(e)[0]; const val = await A('GET', `/session/${s}/element/${id}/attribute/value`); log('  interruptor:', val); if (val === '0') await A('POST', `/session/${s}/element/${id}/click`, {}); }
      } catch (e) { log('  interruptor:', e.message.slice(0, 120)); }
      await tocar(['Añadir', 'Add']);
      await sleep(3000);
      await exec('mobile: pressButton', { name: 'home' }); await sleep(3000);
      await pantalla('inicio'); captura('pantalla-de-inicio');
      await exec('mobile: activateApp', { bundleId: 'com.apple.springboard' }).catch(() => { });
      // El icono nuevo queda en la segunda página (el 05/12 estaba ahí, con visible="false"): pasar de página y tocar el
      // icono visible
      let icono = false;
      for (let pg = 0; pg < 3 && !icono; pg++) {
        try {
          const els = await A('POST', `/session/${s}/elements`, { using: '-ios predicate string', value: "type == 'XCUIElementTypeIcon' AND name == 'Celaje' AND visible == 1" });
          if (els.length) { await A('POST', `/session/${s}/element/${Object.values(els[0])[0]}/click`, {}); icono = true; log('  tocado el icono de Celaje (página ' + (pg + 1) + ')'); break; }
        } catch { }
        await exec('mobile: swipe', { direction: 'left' }).catch(() => { }); await sleep(1500);
      }
      if (!icono) { captura('sin-icono'); await pantalla('sin-icono'); log('  NO se encontró el icono visible de Celaje'); }
      if (icono) {
        await sleep(20000); captura('instalada-1');
        await pantalla('instalada');
        // Aviso de ubicación propio y después la pregunta del sistema
        if (await tocar(['Continuar'], 8000)) { await sleep(2500); captura('instalada-permiso'); await tocar(['Permitir al usarse la app', 'Permitir una vez', 'Permitir', 'Allow While Using App', 'Allow'], 6000); }
        await sleep(15000); captura('instalada-2');
        // (29/12/2026) «No se ha podido saber dónde estás» con el permiso dado: ¿el simulador ha perdido la posición o es la web?
        // Se le vuelve a dar la posición y se pide otra vez con el botón de la app
        const hay = async t => { try { return (await A('POST', `/session/${s}/elements`, { using: '-ios predicate string', value: `label CONTAINS '${t}'` })).length; } catch { return -1; } };
        for (let k = 1; k <= 3 && await hay('No se ha podido saber'); k++) {
          log('  sin posición (vez ' + k + '): se repone la del simulador y se vuelve a pedir');
          sh(`xcrun simctl location ${UDID} set ${LAT},${LON}`); await sleep(3000);
          await tocar(['Usar mi ubicación', '~Usar mi ubicación'], 5000); await sleep(4000); captura('instalada-reintento-' + k);
          await tocar(['Permitir al usarse la app', 'Permitir'], 3000); await sleep(16000);
        }
        log('  mensaje de «sin posición» al final:', await hay('No se ha podido saber')); captura('instalada-3');
        await tocar(['No, gracias'], 3000); await sleep(2000);
        for (const t of ['Días', 'Mapa']) { if (await tocar([t], 4000)) { await sleep(6000); captura('instalada-' + t); } }
      }
    } catch (e) { log('Fallo en la instalación:', e.message); captura('fallo-instalada'); await pantalla('fallo'); }
    try { await A('DELETE', `/session/${s}`); } catch { }
  }
  ap.kill();
}

fs.writeFileSync(`${OUT}/informe.txt`, informe.join('\n') + '\n');
log('\nHecho.');

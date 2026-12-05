// Pruebas de celaje.app en el Safari de iPhone (simulador de Apple), en un Mac de GitHub Actions.
// Arranca el simulador, abre la web, la recorre y guarda capturas en capturas/ (y un informe.txt).
// Dos formas de manejar Safari:
//   1) simctl: abrir la dirección y hacer capturas de la pantalla entera (siempre funciona, sin tocar nada);
//   2) safaridriver (WebDriver de Apple) con el simulador: tocar pestañas, abrir hojas y leer errores.
import { execSync, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';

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
const necesitaWD = PRUEBAS.some(p => p === 'pestanas' || p === 'widgets');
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

fs.writeFileSync(`${OUT}/informe.txt`, informe.join('\n') + '\n');
log('\nHecho.');

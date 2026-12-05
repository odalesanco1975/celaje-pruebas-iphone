// Pruebas de celaje.app en el Safari de iPhone (simulador de Apple), en un Mac de GitHub Actions.
// Arranca el simulador, abre la web, la recorre y guarda capturas en capturas/ (y un informe.txt).
// Dos formas de manejar Safari:
//   1) simctl: abrir la dirección y hacer capturas de la pantalla entera (siempre funciona, sin tocar nada);
//   2) safaridriver (WebDriver de Apple) con el simulador: tocar pestañas, abrir hojas y leer errores.
import { execSync, spawn } from 'node:child_process';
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
const necesitaWD = PRUEBAS.some(p => p !== 'inicio');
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
      // Aviso propio de la ubicación (puente_web.js): «Continuar» y después el permiso de Safari
      const aviso = await js(`const b = document.querySelector('.wu-ok'); if (b) { b.click(); return true; } return false;`);
      log('Aviso de ubicación:', aviso ? 'tocado «Continuar»' : 'no salió');
      if (aviso) {
        await sleep(2500); captura('permiso-safari');
        try { const t = await wd('GET', `/session/${sid}/alert/text`); log('Pregunta de Safari:', t); await wd('POST', `/session/${sid}/alert/accept`, {}); log('Permiso aceptado por WebDriver'); }
        catch (e) { log('Sin pregunta que aceptar por WebDriver:', e.message.slice(0, 160)); }
      }
      await sleep(15000);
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

fs.writeFileSync(`${OUT}/informe.txt`, informe.join('\n') + '\n');
log('\nHecho.');

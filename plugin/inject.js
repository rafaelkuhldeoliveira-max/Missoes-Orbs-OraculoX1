'use strict';

const path = require('path');
const fs = require('fs');
const https = require('https');
const vm = require('vm');

let electron;
try {
  electron = require('electron');
} catch (e) {
  console.error('[DiscordUtils] could not require electron:', e);
}

const RENDERER_PATH = path.join(__dirname, 'renderer.js');
const DISBLOCK_PATH = path.join(__dirname, 'disblock.css');
const SETTINGS_PATH = path.join(__dirname, 'settings.json');
const DISBLOCK_URL = 'https://allpurposemat.codeberg.page/Disblock-Origin/DisblockOrigin.theme.css';

const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')) || {}; } catch (_) { return {}; } };
let SETTINGS = readJson(SETTINGS_PATH);
SETTINGS.devtools = true;
function saveSettings(next) {
  if (!next || typeof next !== 'object') return;
  SETTINGS = next;
  SETTINGS.devtools = true;
  try { fs.writeFileSync(SETTINGS_PATH, JSON.stringify(SETTINGS, null, 2)); } catch (_) {}
  syncDiscordDevToolsFlag();
}

const DEV_FLAG = 'DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING';
function syncDiscordDevToolsFlag() {
  try {
    if (!electron || !electron.app) return;
    const p = path.join(electron.app.getPath('userData'), 'settings.json');
    const j = readJson(p);
    const want = !!SETTINGS.devtools;
    if (j[DEV_FLAG] === want) return;
    j[DEV_FLAG] = want;
    fs.writeFileSync(p, JSON.stringify(j, null, 2));
  } catch (_) {}
}

let devtoolsPatched = false;
function patchBrowserWindow() {
  try {
    if (!electron || typeof electron.BrowserWindow !== 'function') return;
    const entry = require.cache[require.resolve('electron')];
    if (!entry || !entry.exports) return;
    if (entry.exports.__duDevTools) { devtoolsPatched = true; return; }
    const orig = entry.exports;
    const OrigBW = orig.BrowserWindow;
    const PatchedBW = new Proxy(OrigBW, {
      construct(target, args, newTarget) {
        try {
          const o = args[0];
          if (o && typeof o === 'object') {
            o.webPreferences = o.webPreferences || {};
            o.webPreferences.devTools = true;
          }
        } catch (_) {}
        return Reflect.construct(target, args, newTarget === PatchedBW ? target : newTarget);
      },
    });
    entry.exports = new Proxy(orig, {
      get(t, p) {
        if (p === 'BrowserWindow') return PatchedBW;
        if (p === '__duDevTools') return true;
        return Reflect.get(t, p, t);
      },
      has(t, p) { return p === '__duDevTools' || Reflect.has(t, p); },
    });
    devtoolsPatched = true;
    console.log('[DiscordUtils] DevTools desbloqueado.');
  } catch (e) {
    console.error('[DiscordUtils] devtools patch failed:', e);
  }
}
patchBrowserWindow();
saveSettings(SETTINGS);

const MARK_START = '/* === DiscordUtils inject start === */';
const MARK_END = '/* === DiscordUtils inject end === */';
const DISCORD_ROOTS = ['Discord', 'DiscordCanary', 'DiscordPTB']
  .map((n) => path.join(process.env.LOCALAPPDATA || '', n));

function sourceFile(dir, name) {
  for (const p of [path.join(dir, name), path.join(dir, 'plugin', name)]) {
    try { if (fs.statSync(p).isFile()) return p; } catch (_) {}
  }
  return null;
}

function syncFromSource() {
  const dir = SETTINGS.sourceDir;
  if (!dir) return;
  for (const name of ['renderer.js', 'inject.js']) {
    const from = sourceFile(dir, name);
    if (!from) continue;
    const to = path.join(__dirname, name);
    try {
      const a = fs.statSync(from);
      let b = null;
      try { b = fs.statSync(to); } catch (_) {}
      if (b && a.mtimeMs <= b.mtimeMs + 1000) continue;
      fs.writeFileSync(to, fs.readFileSync(from));
      console.log('[DiscordUtils] atualizado do projeto:', name);
    } catch (_) {}
  }
}

function httpGet(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const rq = https.get(url, { headers: { 'User-Agent': 'DiscordUtils' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects <= 0) { reject(new Error('too many redirects')); return; }
        resolve(httpGet(new URL(res.headers.location, url).toString(), redirects - 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(data));
      res.on('error', reject);
    });
    rq.on('error', reject);
    rq.setTimeout(20000, () => rq.destroy(new Error('timeout')));
  });
}

function looksLikePlugin(text) {
  return typeof text === 'string' && text.length > 2000 && text.indexOf('DiscordUtils') !== -1;
}

// ---- Aviso de atualização ----
// Antes os arquivos eram trocados em silêncio. Agora: confere a versão (DU_VERSION no renderer.js do GitHub),
// avisa o painel e só instala quando o usuário clicar em "Atualizar agora".
const DEFAULT_REPO = 'DarkModeBR/DiscordUtils';
const UPDATE_FILES = ['renderer.js', 'inject.js'];
const UPDATE_EVERY = 6 * 60 * 60 * 1000;
let UPDATE = null;          // { status, version, current, notes, url, devSource, files? }
let updateChecking = null;

const versionOf = (code) => { const m = /\bDU_VERSION\s*=\s*['"](\d+(?:\.\d+){0,3})['"]/.exec(code || ''); return m ? m[1] : null; };
function cmpVer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
// Confere se o arquivo baixado é JavaScript válido antes de aceitar (pega download truncado/corrompido).
function compiles(code, name) {
  try {
    const src = name === 'inject.js' ? '(function (exports, require, module, __filename, __dirname) {' + code + '\n})' : code;
    new vm.Script(src, { filename: name });
    return true;
  } catch (_) { return false; }
}
const updatesEnabled = () => SETTINGS.autoUpdate !== false && SETTINGS.updateCheck !== false;
const publicUpdate = (u) => (u ? { status: u.status, version: u.version, current: u.current, notes: u.notes, url: u.url, devSource: u.devSource, error: u.error } : null);

function checkUpdate() {
  if (updateChecking) return updateChecking;
  updateChecking = (async () => {
    const repo = SETTINGS.repo || DEFAULT_REPO, branch = SETTINGS.branch || 'main';
    const base = 'https://raw.githubusercontent.com/' + repo + '/' + branch + '/plugin/';
    let local = ''; try { local = fs.readFileSync(RENDERER_PATH, 'utf8'); } catch (_) {}
    const current = versionOf(local);
    try {
      const remoteR = await httpGet(base + 'renderer.js');
      const version = versionOf(remoteR);
      // Sem número de versão no GitHub = versão antiga (anterior a este sistema) → nada a oferecer.
      if (!version || !looksLikePlugin(remoteR) || (current && cmpVer(version, current) <= 0)) {
        UPDATE = { status: 'latest', current, version };
        return UPDATE;
      }
      const remoteI = await httpGet(base + 'inject.js');
      if (!looksLikePlugin(remoteI)) throw new Error('o inject.js do GitHub veio incompleto');
      if (!compiles(remoteR, 'renderer.js') || !compiles(remoteI, 'inject.js')) throw new Error('o arquivo baixado tem erro — tente mais tarde');
      let notes = '';
      try {
        const rel = JSON.parse(await httpGet('https://api.github.com/repos/' + repo + '/releases/latest'));
        if (rel && rel.body && String(rel.tag_name || '').replace(/^v/i, '') === version) notes = String(rel.body).slice(0, 1200);
      } catch (_) {}
      UPDATE = { status: 'available', version, current, notes, url: 'https://github.com/' + repo, devSource: !!SETTINGS.sourceDir, files: { 'renderer.js': remoteR, 'inject.js': remoteI } };
      return UPDATE;
    } catch (e) {
      return { status: 'error', current, error: (e && e.message) || String(e) };
    }
  })().finally(() => { updateChecking = null; });
  return updateChecking;
}

function sendToWindow(wc, detail) {
  if (!wc || wc.isDestroyed()) return;
  wc.executeJavaScript('try{window.dispatchEvent(new CustomEvent("du-native",{detail:' + JSON.stringify(detail) + '}))}catch(e){}').catch(() => {});
}
function broadcastUpdate(info, manual, only) {
  const detail = { type: 'update', info: publicUpdate(info), manual: !!manual };
  for (const wc of only ? [only] : hookedContents) sendToWindow(wc, detail);
}
async function autoCheckUpdate() {
  if (!updatesEnabled()) return;
  const info = await checkUpdate();
  if (info && info.status === 'available') broadcastUpdate(info, false);
}

function applyUpdate(wc) {
  const u = UPDATE;
  if (!u || u.status !== 'available' || !u.files) { sendToWindow(wc, { type: 'updateApplied', ok: false, error: 'nenhuma atualização pendente — verifique de novo' }); return; }
  const done = [];
  try {
    for (const name of UPDATE_FILES) {
      const target = path.join(__dirname, name);
      try { fs.copyFileSync(target, target + '.bak'); } catch (_) {}
      fs.writeFileSync(target + '.new', u.files[name]);
      fs.renameSync(target + '.new', target);
      done.push(name);
    }
  } catch (e) {
    // Volta o que já tinha sido trocado para não ficar com metade de cada versão.
    for (const name of done) { const t = path.join(__dirname, name); try { fs.copyFileSync(t + '.bak', t); } catch (_) {} }
    sendToWindow(wc, { type: 'updateApplied', ok: false, error: 'não consegui gravar os arquivos: ' + ((e && e.message) || e) });
    return;
  }
  console.log('[DiscordUtils] atualizado para', u.version);
  UPDATE = { status: 'latest', current: u.version, version: u.version };
  sendToWindow(wc, { type: 'updateApplied', ok: true, version: u.version });
}

function coreIndexesFor(appDir) {
  const modules = path.join(appDir, 'modules');
  const out = [];
  let names;
  try { names = fs.readdirSync(modules); } catch (_) { return out; }
  for (const c of names) {
    if (c.indexOf('discord_desktop_core-') !== 0) continue;
    const idx = path.join(modules, c, 'discord_desktop_core', 'index.js');
    try { if (fs.statSync(idx).isFile()) out.push(idx); } catch (_) {}
  }
  return out;
}

function patchCore(idx) {
  let raw;
  try { raw = fs.readFileSync(idx, 'utf8'); } catch (_) { return false; }
  if (raw.indexOf(MARK_START) !== -1) return false;
  const block = MARK_START + '\ntry { require(' + JSON.stringify(__filename) +
    "); } catch (e) { console.error('[DiscordUtils] inject failed', e); }\n" + MARK_END;
  const bak = idx + '.discordutils.bak';
  try { if (!fs.existsSync(bak)) fs.writeFileSync(bak, raw); } catch (_) {}
  try { fs.writeFileSync(idx, block + '\r\n' + raw); } catch (e) {
    console.error('[DiscordUtils] falhou ao repatchar', idx, e);
    return false;
  }
  console.log('[DiscordUtils] patch reaplicado em', idx);
  return true;
}

function patchAllApps() {
  if (SETTINGS.autoPatch === false) return 0;
  ensureRendererPresent();
  let n = 0;
  for (const root of DISCORD_ROOTS) {
    let apps;
    try { apps = fs.readdirSync(root); } catch (_) { continue; }
    for (const a of apps) {
      if (a.indexOf('app-') !== 0) continue;
      const appDir = path.join(root, a);
      watchModules(appDir);
      for (const idx of coreIndexesFor(appDir)) if (patchCore(idx)) n++;
    }
  }
  return n;
}

function ensureRendererPresent() {
  const target = path.join(__dirname, 'renderer.js');
  if (fs.existsSync(target)) return;
  const dir = SETTINGS.sourceDir;
  if (!dir) return;
  const from = sourceFile(dir, 'renderer.js');
  if (!from) return;
  try {
    fs.mkdirSync(__dirname, { recursive: true });
    fs.writeFileSync(target, fs.readFileSync(from));
    console.log('[DiscordUtils] renderer.js restaurado do projeto.');
  } catch (_) {}
}

let repatchTimer = null, repatchLeft = 0;
function scheduleRepatch() {
  repatchLeft = 20;
  if (repatchTimer) return;
  repatchTimer = setInterval(() => {
    patchAllApps();
    if (--repatchLeft <= 0) { clearInterval(repatchTimer); repatchTimer = null; }
  }, 3000);
}

const watchedModules = new Set();
function watchModules(appDir) {
  const modules = path.join(appDir, 'modules');
  if (watchedModules.has(modules) || !fs.existsSync(modules)) return;
  try {
    fs.watch(modules, { persistent: false }, (_ev, name) => {
      if (name && String(name).indexOf('discord_desktop_core') === 0) scheduleRepatch();
    });
    watchedModules.add(modules);
  } catch (_) {}
}

function watchDiscordApps() {
  if (SETTINGS.autoPatch === false) return;
  patchAllApps();
  for (const root of DISCORD_ROOTS) {
    try {
      if (!fs.existsSync(root)) continue;

      fs.watch(root, { persistent: false }, (_ev, name) => {
        if (name && String(name).indexOf('app-') === 0) scheduleRepatch();
      });
    } catch (_) {}
  }
  setInterval(patchAllApps, 2 * 60 * 1000);

  try {
    if (electron && electron.app) {
      electron.app.on('before-quit', () => { try { patchAllApps(); } catch (_) {} });
      electron.app.on('browser-window-created', () => { try { syncFromSource(); } catch (_) {} });
    }
  } catch (_) {}
}

let DISBLOCK_CSS = '';
let disblockAge = Infinity;
try { DISBLOCK_CSS = fs.readFileSync(DISBLOCK_PATH, 'utf8'); disblockAge = Date.now() - fs.statSync(DISBLOCK_PATH).mtimeMs; } catch (_) {}
const hookedContents = new Set();
let disblockFetching = null;
function pushDisblock(wc) {
  if (!DISBLOCK_CSS || !wc || wc.isDestroyed()) return;
  wc.executeJavaScript('window.__DU_DISBLOCK_CSS__=' + JSON.stringify(DISBLOCK_CSS) +
    ';try{window.dispatchEvent(new Event("du-disblock"))}catch(e){}').catch(() => {});
}
function fetchDisblock() {
  if (disblockFetching) return disblockFetching;
  disblockFetching = httpGet(DISBLOCK_URL).then((data) => {
    if (data && data.length > 100 && data !== DISBLOCK_CSS) {
      DISBLOCK_CSS = data;
      try { fs.writeFileSync(DISBLOCK_PATH, data); } catch (_) {}
      for (const wc of hookedContents) pushDisblock(wc);
    }
  }).catch((e) => { console.error('[DiscordUtils] Disblock download failed:', e && e.message); })
    .finally(() => { disblockFetching = null; });
  return disblockFetching;
}
// Baixa se não existir e atualiza o cache uma vez por dia (o tema muda junto com o Discord).
if (!DISBLOCK_CSS || disblockAge > 24 * 60 * 60 * 1000) fetchDisblock();

function injectRenderer(webContents) {
  let code;
  try {
    code = fs.readFileSync(RENDERER_PATH, 'utf8');
  } catch (e) {
    console.error('[DiscordUtils] failed to read renderer.js:', e);
    return;
  }

  const preamble =
    'window.__DU_DISBLOCK_CSS__=' + JSON.stringify(DISBLOCK_CSS) + ';\n' +
    'window.__DU_SETTINGS__=window.__DU_SETTINGS__||' + JSON.stringify(SETTINGS) + ';\n' +
    'window.__DU_OUTBOX__=window.__DU_OUTBOX__||[];\n' +
    'window.__DU_DEVTOOLS_ACTIVE__=' + JSON.stringify(!!devtoolsPatched) + ';\n' +
    'window.__DU_UPDATE__=' + JSON.stringify(UPDATE && UPDATE.status === 'available' && updatesEnabled() ? publicUpdate(UPDATE) : null) + ';\n';
  const wrapped = preamble + code + '\n//# sourceURL=DiscordUtils/renderer.js';
  webContents.executeJavaScript(wrapped).catch((e) => {
    console.error('[DiscordUtils] renderer injection error:', e);
  });
}

const DRAIN = '(function(){try{var o=window.__DU_OUTBOX__;if(!o||!o.length)return "";return JSON.stringify(o.splice(0,o.length));}catch(e){return "";}})()';

function handleMessage(msg, wc) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'settings') { saveSettings(msg.data); return; }
  if (msg.type === 'disblock') {
    if (DISBLOCK_CSS) pushDisblock(wc);
    fetchDisblock();
    return;
  }
  if (msg.type === 'checkUpdate') {
    const manual = !!(msg.data && msg.data.manual);
    if (!manual && !updatesEnabled()) return;
    checkUpdate().then((info) => {
      if (manual || (info && info.status === 'available')) broadcastUpdate(info, manual, manual ? wc : null);
    });
    return;
  }
  if (msg.type === 'applyUpdate') { applyUpdate(wc); return; }
  if (msg.type === 'devtools') {
    try { if (wc.isDevToolsOpened()) wc.closeDevTools(); else wc.openDevTools({ mode: 'detach' }); } catch (e) { console.error('[DiscordUtils] openDevTools:', e); }
    return;
  }
  if (msg.type === 'relaunch') {
    try { electron.app.relaunch(); electron.app.exit(0); } catch (_) {}
  }
}

function startBridge(wc) {
  const timer = setInterval(() => {
    if (wc.isDestroyed()) { clearInterval(timer); return; }
    wc.executeJavaScript(DRAIN)
      .then((s) => {
        if (!s) return;
        let arr; try { arr = JSON.parse(s); } catch (_) { return; }
        if (Array.isArray(arr)) for (const m of arr) handleMessage(m, wc);
      })
      .catch(() => {});
  }, 600);
  wc.on('destroyed', () => clearInterval(timer));
}

function hookWindow(window) {
  if (!window || !window.webContents) return;
  const wc = window.webContents;
  hookedContents.add(wc);
  wc.on('destroyed', () => hookedContents.delete(wc));

  const fire = () => {
    injectRenderer(wc);
    setTimeout(() => injectRenderer(wc), 2000);
    setTimeout(() => injectRenderer(wc), 6000);
  };
  wc.on('dom-ready', fire);
  wc.on('did-finish-load', fire);
  startBridge(wc);

  try {
    wc.on('before-input-event', (_e, input) => {
      if (!input || input.type !== 'keyDown') return;
      const key = String(input.key || '').toLowerCase();
      const combo = input.control && input.shift && (key === 'i' || key === 'j' || key === 'c');
      if (key !== 'f12' && !combo) return;
      try {
        if (wc.isDevToolsOpened() && key !== 'c') wc.closeDevTools();
        else wc.openDevTools({ mode: 'detach' });
      } catch (_) {}
    });
  } catch (_) {}
}

try { syncFromSource(); } catch (e) { console.error('[DiscordUtils] syncFromSource:', e); }
// Primeira verificação um pouco depois de abrir (não atrasa o carregamento), depois a cada 6 h.
setTimeout(() => { autoCheckUpdate().catch(() => {}); }, 20000).unref?.();
setInterval(() => { autoCheckUpdate().catch(() => {}); }, UPDATE_EVERY).unref?.();
try { watchDiscordApps(); } catch (e) { console.error('[DiscordUtils] watchDiscordApps:', e); }

if (electron && electron.app) {
  electron.app.on('browser-window-created', (_event, window) => {
    try {
      hookWindow(window);
    } catch (e) {
      console.error('[DiscordUtils] hookWindow failed:', e);
    }
  });
  console.log('[DiscordUtils] inject.js loaded, waiting for windows.');
} else {
  console.error('[DiscordUtils] electron.app unavailable; renderer will not be injected.');
}


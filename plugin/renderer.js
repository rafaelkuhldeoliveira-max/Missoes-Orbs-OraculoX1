if (window.__DiscordUtilsLoaded) {  } else {
  window.__DiscordUtilsLoaded = true;
  if (!window.DiscordNative) {  } else {
  (function () {
    'use strict';

    const NS = 'DiscordUtils';
    // Aumente a cada versão publicada no GitHub — o aviso de atualização compara este número.
    const DU_VERSION = '2.0.0';
    const API = 'https://discord.com/api/v10';
    const CDN = 'https://cdn.discordapp.com';
    const log = (...a) => console.log(`[${NS}]`, ...a);
    const sl = (ms) => new Promise((r) => setTimeout(r, ms));

    const slCancel = async (ms, ctx) => { const end = Date.now() + ms; while (Date.now() < end) { if (ctx && ctx.cancelled) return; await sl(Math.min(250, end - Date.now())); } };
    let MY_ID = null;

    (function restoreLocalStorage() {
      try {
        if (window.localStorage) return;

        let ls = null;
        try { const proto = Object.getPrototypeOf(window); ls = proto && proto.localStorage; } catch (_) {}
        if (!ls) {
          let f = document.getElementById('du-ls-frame');
          if (!f) {
            f = document.createElement('iframe');
            f.id = 'du-ls-frame';
            f.setAttribute('aria-hidden', 'true');
            f.style.cssText = 'display:none!important;width:0;height:0;border:0';
            (document.body || document.documentElement).appendChild(f);
          }
          try { ls = f.contentWindow && f.contentWindow.localStorage; } catch (_) {}
        }
        if (!ls) { log('localStorage indisponível — usando só settings.json.'); return; }
        Object.defineProperty(window, 'localStorage', { configurable: true, get: () => ls });
        log('localStorage restaurado.');
      } catch (e) { log('não deu pra restaurar o localStorage:', e); }
    })();

    function looksLikeToken(t) { if (typeof t !== 'string') return false; const s = t.replace(/^Bearer\s+/i, '').replace(/^"|"$/g, ''); return s.length > 40 && (s.includes('.') || s.startsWith('mfa.')); }
    let _tok = null, _sp = null;
    (function hookAuth() {
      try { const of = window.fetch; if (typeof of === 'function' && !of.__duHooked) { const w = function () { try { const h = arguments[1] && arguments[1].headers; if (h) { const pick = (k) => (typeof h.get === 'function' ? h.get(k) : (h[k] !== undefined ? h[k] : h[k.toLowerCase()])); const a = pick('Authorization') || pick('authorization'); if (looksLikeToken(a)) _tok = String(a).replace(/^Bearer\s+/i, '').replace(/^"|"$/g, ''); const s = pick('X-Super-Properties') || pick('x-super-properties'); if (s) _sp = String(s); } } catch (_) {} return of.apply(this, arguments); }; w.__duHooked = true; window.fetch = w; } } catch (_) {}
      try { const sh = XMLHttpRequest.prototype.setRequestHeader; if (!sh.__duHooked) { const w = function (k, v) { try { const n = String(k); if (/^authorization$/i.test(n) && looksLikeToken(v)) _tok = String(v).replace(/^Bearer\s+/i, '').replace(/^"|"$/g, ''); else if (/^x-super-properties$/i.test(n) && v) _sp = String(v); } catch (_) {} return sh.apply(this, arguments); }; w.__duHooked = true; XMLHttpRequest.prototype.setRequestHeader = w; } } catch (_) {}
    })();

    // ---- Bloqueio de envios (telemetria / "digitando…") ----
    // Intercepta XHR, fetch e sendBeacon e responde como se o Discord tivesse aceitado,
    // assim o cliente não fica tentando reenviar.
    const DAPI = '^https:\\/\\/(?:[a-z0-9-]+\\.)?discord(?:app)?\\.com\\/api(?:\\/v\\d+)?';
    const NET_RULES = {
      notrack: { status: 204, re: [
        new RegExp(DAPI + '\\/(?:science|track|metrics(?:\\/v\\d+)?)(?:[/?#]|$)', 'i'),
        /^https:\/\/(?:[a-z0-9-]+\.)?discord(?:app)?\.com\/error-reporting-proxy\//i,
        /^https:\/\/[^/]*\.sentry\.io\//i,
      ] },
      silenttyping: { method: 'POST', status: 204, re: [new RegExp(DAPI + '\\/channels\\/\\d+\\/typing(?:[?#]|$)', 'i')] },
    };
    const netOn = new Set(), netStats = { notrack: 0, silenttyping: 0 };
    function netMatch(method, url) {
      if (!netOn.size || url == null) return null;
      let href; try { href = new URL(String(url), location.href).href; } catch (_) { return null; }
      for (const k of netOn) {
        const r = NET_RULES[k];
        if (r.method && r.method !== method) continue;
        if (r.re.some((x) => x.test(href))) { netStats[k]++; return r; }
      }
      return null;
    }
    function setNetRule(k, on) { if (!NET_RULES[k]) return; if (on) netOn.add(k); else netOn.delete(k); installNetBlock(); }
    function installNetBlock() {
      if (installNetBlock.done) return; installNetBlock.done = true;
      try {
        const XP = XMLHttpRequest.prototype, open = XP.open, send = XP.send;
        XP.open = function (m, u) { try { this.__duBlock = netMatch(String(m || 'GET').toUpperCase(), u); } catch (_) { this.__duBlock = null; } return open.apply(this, arguments); };
        XP.send = function () {
          const r = this.__duBlock;
          if (!r) return send.apply(this, arguments);
          const x = this, def = (k, v) => { try { Object.defineProperty(x, k, { configurable: true, get: () => v }); } catch (_) {} };
          setTimeout(() => {
            def('readyState', 4); def('status', r.status); def('statusText', r.status === 204 ? 'No Content' : 'OK'); def('responseText', ''); def('response', '');
            x.getAllResponseHeaders = () => ''; x.getResponseHeader = () => null;
            for (const t of ['readystatechange', 'load', 'loadend']) { try { x.dispatchEvent(new ProgressEvent(t)); } catch (_) {} }
          }, 0);
        };
      } catch (e) { log('bloqueio XHR falhou', e); }
      try {
        const f = window.fetch;
        if (typeof f === 'function') {
          window.fetch = function (input, init) {
            try {
              const url = typeof input === 'string' || input instanceof URL ? String(input) : input && input.url;
              const m = String((init && init.method) || (input && typeof input === 'object' && input.method) || 'GET').toUpperCase();
              const r = netMatch(m, url);
              if (r) return Promise.resolve(new Response(null, { status: r.status }));
            } catch (_) {}
            return f.apply(this, arguments);
          };
        }
      } catch (e) { log('bloqueio fetch falhou', e); }
      try {
        const nb = navigator.sendBeacon;
        if (typeof nb === 'function') navigator.sendBeacon = function (url) { try { if (netMatch('POST', url)) return true; } catch (_) {} return nb.apply(this, arguments); };
      } catch (_) {}
    }

    let wpReq = null;
    function getRequire() { if (wpReq && wpReq.c) return wpReq; try { window.webpackChunkdiscord_app.push([[Symbol(NS)], {}, (r) => { wpReq = r; }]); } catch (_) {} return wpReq && wpReq.c ? wpReq : null; }
    function candidatesOf(exp) { const out = []; for (const key of [null, 'default', 'Z', 'ZP', 'YY', 'Y']) { let c; try { c = key === null ? exp : exp[key]; } catch (_) { continue; } if (c && (typeof c === 'object' || typeof c === 'function')) out.push(c); } return out; }
    function find(filter) { const req = getRequire(); if (!req || !req.c) return null; for (const id in req.c) { let exp; try { exp = req.c[id] && req.c[id].exports; } catch (_) { continue; } if (!exp || exp === window || exp === document) continue; for (const c of candidatesOf(exp)) { try { if (filter(c)) return c; } catch (_) {} } } return null; }
    const findByProps = (...p) => find((c) => p.every((k) => { try { return typeof c[k] !== 'undefined'; } catch (_) { return false; } }));
    const findByMethods = (...p) => find((c) => p.every((k) => { try { return typeof c[k] === 'function'; } catch (_) { return false; } }));

    function getToken() {
      if (looksLikeToken(_tok)) return _tok;
      try { const a = findByProps('getToken', 'getId') || findByProps('getToken'); if (a && typeof a.getToken === 'function') { const t = a.getToken(); if (looksLikeToken(t)) return String(t).replace(/^"|"$/g, ''); } } catch (_) {}
      let f = null; try { find((c) => { if (typeof c.getToken === 'function') { try { const t = c.getToken(); if (looksLikeToken(t)) { f = t; return true; } } catch (_) {} } return false; }); } catch (_) {}
      if (f) return String(f).replace(/^"|"$/g, '');
      for (const s of [() => localStorage, () => sessionStorage]) { try { const ls = s(); const t = ls.getItem('token') || ls.getItem('Token'); if (t) { const v = String(t).replace(/^"|"$/g, ''); if (looksLikeToken(v)) return v; } } catch (_) {} }
      return null;
    }
    const findRestAPI = () => findByProps('getAPIBaseURL', 'get') || findByProps('get', 'post', 'put', 'patch', 'del');

    function superProps() {
      if (_sp) return _sp;
      try { const m = findByProps('getSuperPropertiesBase64'); if (m) { const v = m.getSuperPropertiesBase64(); if (v) return (_sp = String(v)); } } catch (_) {}
      try { const m = findByProps('getSuperProperties'); if (m) { const v = m.getSuperProperties(); if (v) return (_sp = btoa(JSON.stringify(v))); } } catch (_) {}
      return null;
    }
    async function req(path, opts = {}) {
      const method = (opts.method || 'GET').toUpperCase();
      const token = getToken();
      if (token) {
        const headers = { Authorization: token };
        if (opts.json !== undefined) headers['Content-Type'] = 'application/json';
        const sp = superProps(); if (sp) headers['X-Super-Properties'] = sp;
        if (opts.headers) Object.assign(headers, opts.headers);
        const res = await fetch(API + path, { method, headers, body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined, cache: 'no-store' });
        let data = null; try { data = await res.json(); } catch (_) {}
        let retryAfter = null; try { const h = res.headers.get('retry-after'); if (h != null && h !== '' && isFinite(Number(h))) retryAfter = Number(h); } catch (_) {}
        return { ok: res.ok, status: res.status, data, retryAfter };
      }
      try { const rest = findRestAPI(); if (rest && method === 'GET' && rest.get) { const r = await rest.get({ url: path }); const st = r.status ?? 200; return { ok: st >= 200 && st < 300, status: st, data: r.body !== undefined ? r.body : r }; } } catch (_) {}
      throw new Error('token indisponível — aguarde o Discord carregar');
    }

    function limiter(start = 420, min = 220, max = 6000) {
      return {
        d: start, min, max, s: 0,
        ok() { if (++this.s >= 3) { this.s = 0; this.d = Math.max(this.min, Math.round(this.d * 0.8)); } },
        hit() { this.s = 0; this.d = Math.min(this.max, Math.round(this.d * 1.5) + 100); },
      };
    }
    const GLOBAL_RL = { until: 0 };
    async function reqRL(path, opts, ctx, lim) {
      for (let attempt = 0; attempt < 80; attempt++) {
        if (ctx && ctx.cancelled) return { ok: false, status: 0, data: null, cancelled: true };
        const wait = GLOBAL_RL.until - Date.now();
        if (wait > 0) { await slCancel(Math.min(wait, 30000), ctx); continue; }
        let r;
        try { r = await req(path, opts); } catch (_) { await slCancel(1500, ctx); continue; }
        if (r.status === 429) {
          const d = r.data || {};
          const raw = d.retry_after != null ? d.retry_after : (d.retryAfter != null ? d.retryAfter : r.retryAfter);
          let ra = raw == null ? NaN : Number(raw);
          // 429 sem corpo JSON = bloqueio do Cloudflare; insistir rápido só aumenta o bloqueio.
          if (!isFinite(ra) || ra < 0) ra = r.data ? 1 : 30;
          const ms = Math.min(60000, Math.round(ra > 1000 ? ra : ra * 1000) + 300);
          if (lim) lim.hit();
          if (d.global || !r.data) GLOBAL_RL.until = Date.now() + ms;
          if (ctx && ctx.note) ctx.note(`Limite atingido — retomando em ${Math.ceil(ms / 1000)}s…`);
          await slCancel(ms, ctx);
          continue;
        }
        if (r.status >= 500 && r.status < 600) { await slCancel(Math.min(15000, 1000 + attempt * 500), ctx); continue; }
        if (lim) lim.ok();
        return r;
      }
      return { ok: false, status: 429, data: null };
    }

    async function pool(items, size, worker, ctx) {
      let i = 0;
      const n = Math.max(1, Math.min(size, items.length));
      await Promise.all(new Array(n).fill(0).map(async () => {
        for (;;) {
          if (ctx && ctx.cancelled) return;
          const idx = i++;
          if (idx >= items.length) return;
          try { await worker(items[idx], idx); } catch (_) {}
        }
      }));
    }

    const _sc = {};
    const store = (key, ...m) => (_sc[key] = _sc[key] || findByMethods(...m));
    const Stores = { get user() { return store('user', 'getCurrentUser', 'getUser'); } };
    const currentUser = () => { try { const us = Stores.user; return us && us.getCurrentUser ? us.getCurrentUser() : null; } catch (_) { return null; } };
    const DISCORD_EPOCH = 1420070400000;
    const snowStr = (id) => { try { return new Date(Number(BigInt(id) >> 22n) + DISCORD_EPOCH).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }); } catch (_) { return '—'; } };

    const cache = { get(k) { try { return JSON.parse(localStorage.getItem('DiscordUtils.cache.' + k) || 'null'); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem('DiscordUtils.cache.' + k, JSON.stringify(v)); } catch (_) {} } };
    const POS_KEY = 'DiscordUtils.pos';
    const loadPos = () => { try { return JSON.parse(localStorage.getItem(POS_KEY) || 'null'); } catch (_) { return null; } };
    const savePos = (p) => { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch (_) {} };

    const defAvatar = (id) => `${CDN}/embed/avatars/${Number(BigInt(id) >> 22n) % 6}.png`;

    const avatarUrl = (id, hash, s = 128, anim = true) => (!hash ? defAvatar(id) : `${CDN}/avatars/${id}/${hash}.${anim && hash.startsWith('a_') ? 'gif' : 'png'}?size=${s}`);
    const bannerUrl = (id, hash, s = 600) => (!hash ? '' : `${CDN}/banners/${id}/${hash}.${hash.startsWith('a_') ? 'gif' : 'png'}?size=${s}`);
    const iconUrl = (gid, hash, s = 96, anim = true) => (!hash ? '' : `${CDN}/icons/${gid}/${hash}.${anim && hash.startsWith('a_') ? 'gif' : 'png'}?size=${s}`);
    const tagBadgeUrl = (gid, badge) => (!gid || !badge ? '' : `${CDN}/guild-tag-badges/${gid}/${badge}.png?size=48`);
    const badgeIconUrl = (b) => b.simple_icon_url || (b.icon ? `${CDN}/badge-icons/${b.icon}.png` : '');
    const NITRO = { 0: null, 1: 'Nitro Classic', 2: 'Nitro', 3: 'Nitro Basic' };

    const P = {
      gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
      user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
      users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
      chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z"/>',
      x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
      trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
      userMinus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="23" y1="11" x2="17" y2="11"/>',
      door: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
      bellOff: '<path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><line x1="1" y1="1" x2="23" y2="23"/>',
      search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
      refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
      link: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
      calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
      mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="22,6 12,13 2,6"/>',
      shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
      hash: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
      eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
      alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
      wand: '<path d="M15 4V2"/><path d="M15 16v-2"/><path d="M8 9h2"/><path d="M20 9h2"/><path d="M17.8 11.8L19 13"/><path d="M15 9h0"/><path d="M17.8 6.2L19 5"/><path d="M3 21l9-9"/><path d="M12.2 6.2L11 5"/>',
      zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
      droplet: '<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/>',
      sparkles: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/><path d="M19 15l.7 2.1L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.9z"/>',
      rocket: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>',
      compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
      play: '<polygon points="5 3 19 12 5 21 5 3"/>',
      check: '<polyline points="20 6 9 17 4 12"/>',
      info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
      code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
      terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
      clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
      bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
      power: '<path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/>',
      pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
      list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
      layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
      chevron: '<polyline points="6 9 12 15 18 9"/>',
    };
    const icon = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;

    const GEAR_FILLED = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

    const STYLE_ID = 'discord-utils-style', NAV_ID = 'du-nav-item';
    function injectBaseStyle() {
      if (document.getElementById(STYLE_ID)) return;
      const s = document.createElement('style'); s.id = STYLE_ID;
      s.textContent = `
        #${NAV_ID}{display:flex;align-items:center;height:42px;padding:0 8px;margin:1px 0;border-radius:8px;cursor:pointer;color:var(--channels-default,#949ba4);font-family:var(--font-primary,"gg sans",system-ui,sans-serif)}
        #${NAV_ID}:hover{background:var(--background-modifier-hover,rgba(255,255,255,.06));color:var(--interactive-hover,#f2f3f5)}
        #${NAV_ID} .du-ico{display:flex;align-items:center;justify-content:center;width:32px;height:32px;margin-right:12px;flex:0 0 auto}
        #${NAV_ID} .du-lbl{font-size:16px;font-weight:700;white-space:nowrap}

        #du-panel{--bg:#08080a;--bg2:#0e0e11;--bg3:#141417;--line:rgba(220,38,38,.22);--txt:#f1f1f1;--mut:#9b9ba3;--acc:#dc2626;--red:#ef4444;--warn:#e0913a;
          position:fixed;z-index:2147483000;width:min(440px,calc(100vw - 24px));max-height:min(700px,84vh);display:none;flex-direction:column;overflow:hidden;
          background:var(--bg);color:var(--txt);border:1px solid var(--line);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.65),0 0 0 1px rgba(0,0,0,.3);
          font-family:var(--font-primary,"gg sans",system-ui,sans-serif);opacity:0;transform:scale(.97);transition:opacity .14s,transform .14s}
        #du-panel.open{display:flex;opacity:1;transform:scale(1)}
        @media (prefers-reduced-motion:reduce){#du-panel{transition:none}}
        #du-panel *{box-sizing:border-box}
        #du-panel .du-head{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:12px 14px;background:var(--bg2);border-bottom:1px solid var(--line);cursor:grab;user-select:none}
        #du-panel .du-head:active{cursor:grabbing}
        #du-panel .du-brand{display:flex;align-items:center;gap:9px;flex:1}
        #du-panel .du-brand .du-g{color:var(--acc);display:flex}
        #du-panel .du-title{font-size:14px;font-weight:700}
        #du-panel .du-x{display:flex;padding:5px;border:none;background:none;color:var(--mut);cursor:pointer;border-radius:6px}
        #du-panel .du-x:hover{color:var(--txt);background:rgba(255,255,255,.06)}

        #du-panel .du-tabs{flex:0 0 auto;display:flex;flex-wrap:wrap;padding:6px;gap:3px;background:var(--bg2);border-bottom:1px solid var(--line)}
        #du-panel .du-tab{flex:1 1 30%;min-width:74px;display:flex;align-items:center;justify-content:center;gap:5px;padding:8px 3px;border:none;background:none;color:var(--mut);cursor:pointer;border-radius:8px;font-size:11px;font-weight:600;white-space:nowrap;transition:color .12s,background .12s}
        #du-panel .du-tab svg{flex:0 0 auto}
        #du-panel .du-tab:hover{color:var(--txt);background:rgba(255,255,255,.04)}
        #du-panel .du-tab.active{color:var(--txt);background:rgba(220,38,38,.14);box-shadow:inset 0 0 0 1px rgba(220,38,38,.35)}

        #du-panel .du-body{position:relative;flex:1 1 auto;min-height:120px;padding:14px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}

        @media (max-height:820px){#du-panel{max-height:min(700px,88vh)}}
        @media (max-height:620px){#du-panel{max-height:92vh}#du-panel .du-body{padding:11px;min-height:90px}#du-panel .du-tab{padding:6px 3px}}
        @media (max-width:560px){#du-panel{width:calc(100vw - 16px)}}
        #du-panel .du-sec{font-size:10.5px;text-transform:uppercase;letter-spacing:.7px;color:var(--mut);margin:14px 0 8px;font-weight:700}
        #du-panel .du-sec:first-child{margin-top:0}
        #du-panel .du-hint{font-size:11px;color:var(--mut);line-height:1.5;margin-top:6px}

        #du-panel .du-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:10px;margin:6px 0;border:1px solid var(--line);border-radius:10px;background:var(--bg2);color:var(--txt);cursor:pointer;font-size:13px;font-weight:600;transition:background .12s,border-color .12s}
        #du-panel .du-btn:hover{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.14)}
        #du-panel .du-btn:disabled{opacity:.45;cursor:default}
        #du-panel .du-btn.acc{background:var(--acc);border-color:var(--acc);color:#fff}
        #du-panel .du-btn.acc:hover{background:#b91c1c}
        #du-panel .du-btn.red{background:rgba(237,66,69,.12);border-color:rgba(237,66,69,.4);color:#ff6b6e}
        #du-panel .du-btn.red:hover{background:rgba(237,66,69,.2)}

        #du-panel .du-input{width:100%;margin:6px 0;padding:10px;border-radius:10px;border:1px solid var(--line);background:#08080b;color:var(--txt);font-size:12px}
        #du-panel .du-input:focus{outline:none;border-color:var(--acc)}
        #du-panel select.du-input{cursor:pointer}

        #du-panel .du-stat{display:flex;align-items:center;gap:11px;padding:9px 11px;margin:5px 0;background:var(--bg2);border:1px solid var(--line);border-radius:10px}
        #du-panel .du-stat .si{display:flex;color:var(--acc);flex:0 0 auto}
        #du-panel .du-stat .sl{flex:0 0 auto;font-size:12px;color:var(--mut)}
        #du-panel .du-stat .sv{flex:1;text-align:right;font-size:12.5px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        #du-panel .du-stat.click{cursor:pointer}

        #du-panel .du-search{display:flex;align-items:center;gap:8px;padding:0 11px;margin-bottom:10px;background:#08080b;border:1px solid var(--line);border-radius:10px}
        #du-panel .du-search svg{color:var(--mut);flex:0 0 auto}
        #du-panel .du-search input{flex:1;padding:9px 0;border:none;background:none;color:var(--txt);font-size:13px}
        #du-panel .du-search input:focus{outline:none}
        #du-panel .du-cnt{font-size:11px;color:var(--mut);margin-bottom:8px}

        #du-panel .du-li{display:flex;align-items:center;gap:10px;padding:8px;margin:4px 0;background:var(--bg2);border:1px solid var(--line);border-radius:10px}
        #du-panel .du-li .av{width:36px;height:36px;border-radius:50%;flex:0 0 auto;background:var(--bg3);display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;color:#fff;overflow:hidden}
        #du-panel .du-li .av.sq{border-radius:10px}
        #du-panel .du-li .av img{width:100%;height:100%;object-fit:cover}
        #du-panel .du-li .inf{flex:1;min-width:0}
        #du-panel .du-li .nm{font-size:13px;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        #du-panel .du-li .sb{font-size:11px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        #du-panel .du-li .ac{display:flex;gap:5px;flex:0 0 auto}
        #du-panel .du-ib{display:flex;padding:7px;border:1px solid var(--line);border-radius:8px;background:none;color:var(--mut);cursor:pointer}
        #du-panel .du-ib:hover{color:#fff;background:rgba(255,255,255,.06)}
        #du-panel .du-ib.red:hover{color:#fff;background:var(--red);border-color:var(--red)}
        #du-panel .du-ib.warn:hover{color:#fff;background:var(--warn);border-color:var(--warn)}
        #du-panel .du-ib.on{color:var(--acc);border-color:rgba(220,38,38,.5)}
        #du-panel .owner{font-size:9px;font-weight:700;color:#000;background:var(--warn);padding:1px 5px;border-radius:4px;margin-left:6px;vertical-align:middle}

        #du-panel .pf-banner{height:100px;margin:-14px -14px 0;background:linear-gradient(135deg,#7f1d1d,#dc2626);background-size:cover;background-position:center}
        #du-panel .pf-av{width:80px;height:80px;border-radius:50%;border:5px solid var(--bg);background:var(--bg3);overflow:hidden;margin:-42px 0 0 2px;position:relative;z-index:1}
        #du-panel .pf-av img{width:100%;height:100%;object-fit:cover}
        #du-panel .pf-nm{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:19px;font-weight:800;color:#fff;margin-top:10px}
        #du-panel .pf-tag{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#fff;background:var(--bg3);border:1px solid var(--line);padding:2px 7px;border-radius:6px}
        #du-panel .pf-tag img{width:14px;height:14px;border-radius:3px}
        #du-panel .pf-un{font-size:13px;color:var(--mut);margin-top:3px}
        #du-panel .pf-badges{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0}
        #du-panel .pf-badges img{width:24px;height:24px}
        #du-panel .pf-nitro{font-size:10.5px;font-weight:700;color:#ffd9a0;background:rgba(224,145,58,.13);border:1px solid rgba(224,145,58,.3);padding:3px 9px;border-radius:20px}
        #du-panel .pf-nums{display:flex;gap:8px;margin:12px 0}
        #du-panel .pf-num{flex:1;text-align:center;background:var(--bg2);border:1px solid var(--line);border-radius:10px;padding:10px 4px}
        #du-panel .pf-num .n{font-family:ui-monospace,Consolas,monospace;font-size:18px;font-weight:700;color:#fff}
        #du-panel .pf-num .l{font-size:10px;color:var(--mut);text-transform:uppercase;letter-spacing:.4px;margin-top:2px}

        #du-panel .du-tg{display:flex;align-items:center;gap:11px;padding:11px;margin:5px 0;background:var(--bg2);border:1px solid var(--line);border-radius:10px;cursor:pointer}
        #du-panel .du-tg .tgi{display:flex;color:var(--acc);flex:0 0 auto}
        #du-panel .du-tg .tgt{flex:1;min-width:0}
        #du-panel .du-tg .tgt b{display:block;font-size:13px;color:#fff;font-weight:600}
        #du-panel .du-tg .tgt small{font-size:11px;color:var(--mut)}
        #du-panel .du-tg .du-cntb{display:block;margin-top:3px;font-size:10.5px;font-weight:700;color:#f87171}
        #du-panel .du-sw{position:relative;width:38px;height:22px;flex:0 0 auto;border-radius:11px;background:#2a2a34;transition:background .15s}
        #du-panel .du-sw::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .15s}
        #du-panel .du-tg.on .du-sw{background:var(--acc)}
        #du-panel .du-tg.on .du-sw::after{transform:translateX(16px)}

        #du-panel .du-duo{display:flex;align-items:stretch;gap:8px;margin:5px 0}
        #du-panel .du-duo>*{margin:0}
        #du-panel .du-duo .du-stat{flex:0 1 auto;gap:8px;padding:9px 12px}
        #du-panel .du-duo .du-stat .sv{flex:0 0 auto;text-align:left;font-weight:700}
        #du-panel .du-duo .du-tg{flex:1 1 auto;min-width:0;gap:9px;padding:9px 11px}
        #du-panel .du-duo .du-tg .tgt b{white-space:normal;line-height:1.25;font-size:12.5px}

        #du-panel .du-qset{margin:8px 0 0;border:1px solid var(--line);border-radius:10px;background:var(--bg2);overflow:hidden}
        #du-panel .du-qset-h{display:flex;align-items:center;gap:8px;width:100%;padding:10px 11px;border:none;background:none;color:var(--txt);cursor:pointer;font-size:12.5px;font-weight:600;text-align:left}
        #du-panel .du-qset-h:hover{background:rgba(255,255,255,.03)}
        #du-panel .du-qset-h .i{display:flex;color:var(--acc);flex:0 0 auto}
        #du-panel .du-qset-h .t{flex:0 0 auto}
        #du-panel .du-qset-h .s{flex:1;min-width:0;font-size:11px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}
        #du-panel .du-qset-h .chev{display:flex;color:var(--mut);flex:0 0 auto;transition:transform .15s}
        #du-panel .du-qset.open .du-qset-h .chev{transform:rotate(180deg);color:var(--acc)}
        #du-panel .du-qset-b{display:none;padding:2px 11px 11px;border-top:1px solid var(--line)}
        #du-panel .du-qset.open .du-qset-b{display:block}
        #du-panel .du-qrow{display:flex;align-items:center;gap:8px;margin-top:10px}
        #du-panel .du-qrow .lbl{flex:0 0 auto;font-size:12px;color:#c9c9d1;font-weight:600}
        #du-panel .du-qrow .du-sel{flex:1;min-width:0;margin:0;padding:8px 10px}
        #du-panel .du-qrow .du-btn{flex:0 0 auto;width:auto;margin:0;padding:8px 12px;font-size:12px}
        #du-panel .du-qset .du-tg{margin:10px 0 0;background:var(--bg)}
        #du-panel .du-qset .du-sec{margin:12px 0 7px}
        #du-panel .du-qset .du-pills{justify-content:flex-start;margin-bottom:0}

        #du-panel .du-upd{display:flex;gap:11px;align-items:flex-start;padding:11px;margin:0 0 12px;border-radius:10px;border:1px solid rgba(220,38,38,.45);background:rgba(220,38,38,.12)}
        #du-panel .du-upd .ui{display:flex;color:#f87171;flex:0 0 auto;margin-top:1px}
        #du-panel .du-upd .ub{flex:1;min-width:0}
        #du-panel .du-upd .ut{font-size:13px;font-weight:700;color:#fff}
        #du-panel .du-upd .um{font-size:11.5px;color:#c9c9d1;margin-top:2px;line-height:1.45;white-space:pre-wrap;max-height:120px;overflow-y:auto}
        #du-panel .du-upd .du-btn{margin:9px 0 0;padding:8px}

        #du-toasts{position:fixed;right:18px;bottom:18px;z-index:2147483040;display:flex;flex-direction:column;gap:10px;align-items:flex-end;width:min(370px,calc(100vw - 36px));pointer-events:none;font-family:var(--font-primary,"gg sans",system-ui,sans-serif)}
        .du-toast{--tc:#8b5cf6;--tcb:rgba(139,92,246,.18);position:relative;box-sizing:border-box;pointer-events:auto;display:flex;align-items:flex-start;gap:12px;width:100%;padding:14px 14px 15px;overflow:hidden;border-radius:14px;border:1px solid rgba(255,255,255,.08);border-left:3px solid var(--tc);background:linear-gradient(150deg,#17171f,#0d0d12);box-shadow:0 18px 44px rgba(0,0,0,.6);color:#ececed;opacity:0;transform:translateX(20px) scale(.97);transition:opacity .22s cubic-bezier(.2,.9,.25,1),transform .22s cubic-bezier(.2,.9,.25,1)}
        .du-toast.in{opacity:1;transform:none}
        .du-toast.out{opacity:0;transform:translateX(20px) scale(.97)}
        .du-toast .ti{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:11px;background:var(--tcb);color:var(--tc)}
        .du-toast .tc{flex:1;min-width:0;padding-top:1px}
        .du-toast .tt{font-size:13.5px;font-weight:800;color:#fff;line-height:1.2}
        .du-toast .tm{margin-top:3px;font-size:12.5px;line-height:1.45;color:#b6b6c4;word-break:break-word}
        .du-toast .tx{flex:0 0 auto;display:flex;padding:4px;border:none;background:none;color:#6f6f7d;cursor:pointer;border-radius:6px}
        .du-toast .tx:hover{color:#fff;background:rgba(255,255,255,.07)}
        .du-toast .tbar{position:absolute;left:0;bottom:0;height:2px;width:100%;background:var(--tc);opacity:.5;transform-origin:left;animation:dutbar linear forwards}
        @keyframes dutbar{from{transform:scaleX(1)}to{transform:scaleX(0)}}

        #du-jobs{position:fixed;right:18px;top:76px;z-index:2147483030;display:none;flex-direction:column;gap:10px;width:min(320px,calc(100vw - 36px));max-height:60vh;overflow-y:auto;font-family:var(--font-primary,"gg sans",system-ui,sans-serif)}
        #du-jobs.on{display:flex}
        .du-job{box-sizing:border-box;padding:12px 13px 11px;border-radius:14px;border:1px solid rgba(255,255,255,.08);background:linear-gradient(150deg,#17171f,#0d0d12);box-shadow:0 16px 40px rgba(0,0,0,.55);color:#ececed}
        .du-job .jh{display:flex;align-items:center;gap:9px}
        .du-job .ji{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9px;background:rgba(220,38,38,.18);color:#f87171}
        .du-job .jt{flex:1;min-width:0;font-size:12.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .du-job .jx{flex:0 0 auto;display:flex;padding:4px;border:none;background:none;color:#6f6f7d;cursor:pointer;border-radius:6px}
        .du-job .jx:hover{color:#fff;background:rgba(237,66,69,.85)}
        .du-job .jbar{height:6px;margin:10px 0 7px;border-radius:4px;background:#22222c;overflow:hidden}
        .du-job .jfill{height:100%;width:0;border-radius:4px;background:linear-gradient(90deg,#991b1b,#dc2626);transition:width .25s}
        .du-job .jfill.ind{width:38%;animation:duind 1.1s infinite ease-in-out}
        @keyframes duind{0%{margin-left:-38%}100%{margin-left:100%}}
        .du-job .jm{display:flex;align-items:baseline;gap:8px}
        .du-job .js{flex:1;min-width:0;font-size:11px;color:#9a9aa8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .du-job .je{flex:0 0 auto;font-size:10.5px;font-weight:700;color:#f87171;white-space:nowrap}
        .du-job .je:empty{display:none}

        #du-modalbg{position:fixed;inset:0;z-index:2147483035;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6);backdrop-filter:blur(2px);opacity:0;transition:opacity .12s}
        #du-modalbg.on{opacity:1}
        #du-modal{width:340px;max-width:90vw;background:#0b0b0f;border:1px solid rgba(255,255,255,.09);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.7);padding:22px 20px;text-align:center;font-family:var(--font-primary,"gg sans",system-ui,sans-serif);transform:scale(.96);transition:transform .12s}
        #du-modalbg.on #du-modal{transform:scale(1)}
        #du-modal .mi{width:48px;height:48px;border-radius:14px;display:flex;align-items:center;justify-content:center;margin:0 auto 14px;background:rgba(220,38,38,.14);color:#dc2626}
        #du-modal .mi.danger{background:rgba(237,66,69,.14);color:#ff6b6e}
        #du-modal .mt{font-size:17px;font-weight:800;color:#fff;margin-bottom:7px}
        #du-modal .mm{font-size:13px;color:#c9c9d1;line-height:1.55}
        #du-modal .mchk{display:flex;align-items:center;justify-content:center;gap:9px;margin-top:16px;font-size:12.5px;color:#c9c9d1;cursor:pointer}
        #du-modal .macts{display:flex;gap:10px;margin-top:20px}
        #du-modal .du-btn{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;margin:0;padding:11px;border:1px solid rgba(255,255,255,.1);border-radius:10px;background:#1b1b23;color:#ececed;cursor:pointer;font-size:13.5px;font-weight:600;transition:background .12s,border-color .12s}
        #du-modal .du-btn:hover{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.16)}
        #du-modal .du-btn:disabled{opacity:.4;cursor:default}
        #du-modal .du-btn.acc{background:#dc2626;border-color:#dc2626;color:#fff}
        #du-modal .du-btn.acc:hover{background:#b91c1c}
        #du-modal .du-btn.red{background:#ed4245;border-color:#ed4245;color:#fff}
        #du-modal .du-btn.red:hover{background:#c93438}

        #du-modalbg.cap{z-index:1000000}
        html.du-captcha-open #du-panel{z-index:999000}
        html.du-captcha-open #du-jobs{z-index:999500}
        html.du-captcha-open #du-toasts{z-index:1000500}
        #du-modal.cap{width:368px}
        #du-modal .cap-box{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:11px;min-height:104px;margin-top:16px;padding:15px 12px;border-radius:12px;background:#08080b;border:1px solid rgba(255,255,255,.07)}
        #du-modal .cap-msg{font-size:12px;line-height:1.5;color:#9a9aa8;text-align:center}
        #du-modal .cap-msg.err{color:#ff8f91}
        #du-modal .cap-go{width:auto;margin:0;padding:9px 22px}

        #du-panel .du-pills{display:flex;justify-content:center;gap:6px;flex-wrap:wrap;margin-bottom:12px}
        #du-panel .du-pill{font-size:11px;font-weight:600;padding:5px 11px;border-radius:20px;border:1px solid var(--line);background:var(--bg2);color:var(--mut);cursor:pointer;white-space:nowrap}
        #du-panel .du-pill:hover{color:var(--txt)}
        #du-panel .du-pill.on{color:#fff;background:rgba(220,38,38,.18);border-color:rgba(220,38,38,.45)}
        #du-panel .q-card{display:flex;gap:11px;padding:11px;margin:6px 0;background:var(--bg2);border:1px solid var(--line);border-radius:12px}
        #du-panel .q-thumb{width:52px;height:52px;border-radius:10px;object-fit:cover;background:var(--bg3);flex:0 0 auto}
        #du-panel .q-body{flex:1;min-width:0}
        #du-panel .q-top{display:flex;align-items:center;gap:8px}
        #du-panel .q-name{flex:1;font-size:13px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        #du-panel .q-meta{font-size:11px;color:var(--mut);margin-top:3px}
        #du-panel .q-reward{display:inline-block;font-size:11px;font-weight:600;color:#ffd9a0;background:rgba(224,145,58,.13);border:1px solid rgba(224,145,58,.3);padding:1px 8px;border-radius:20px;margin-top:6px}
        #du-panel .q-badge{font-size:9.5px;font-weight:700;padding:2px 7px;border-radius:6px;flex:0 0 auto}
        #du-panel .q-badge.available{color:#fca5a5;background:rgba(220,38,38,.16)}
        #du-panel .q-badge.pending{color:#f0b674;background:rgba(224,145,58,.16)}
        #du-panel .q-badge.done{color:#7ee0a3;background:rgba(59,165,93,.16)}
        #du-panel .q-badge.expired{color:#ff8f91;background:rgba(237,66,69,.16)}
        #du-panel .q-badge.reward{color:#ffd9a0;background:rgba(224,145,58,.16)}
        #du-panel .q-do{margin-top:9px;padding:7px}

        /* ===== Tema unificado: nenhum controle com a cara nativa ===== */
        #du-panel,#du-modalbg,#du-jobs,#du-toasts,.du-dd,#du-tip{color-scheme:dark}
        #du-panel ::selection,#du-modal ::selection,#du-toasts ::selection{background:rgba(220,38,38,.4);color:#fff}

        /* Barras de rolagem (vertical e horizontal) */
        #du-panel,#du-panel *,#du-modal,#du-modal *,#du-jobs,#du-jobs *,.du-dd{scrollbar-width:auto!important;scrollbar-color:auto!important}
        #du-panel ::-webkit-scrollbar,#du-modal ::-webkit-scrollbar,#du-jobs::-webkit-scrollbar,#du-jobs ::-webkit-scrollbar,.du-dd::-webkit-scrollbar{width:10px;height:10px;background:transparent}
        #du-panel ::-webkit-scrollbar-track,#du-modal ::-webkit-scrollbar-track,#du-jobs::-webkit-scrollbar-track,#du-jobs ::-webkit-scrollbar-track,.du-dd::-webkit-scrollbar-track{background:transparent;border:none}
        #du-panel ::-webkit-scrollbar-thumb,#du-modal ::-webkit-scrollbar-thumb,#du-jobs::-webkit-scrollbar-thumb,#du-jobs ::-webkit-scrollbar-thumb,.du-dd::-webkit-scrollbar-thumb{min-height:32px;min-width:32px;border-radius:10px;border:3px solid transparent;background:rgba(139,92,246,.32) padding-box}
        #du-panel ::-webkit-scrollbar-thumb:hover,#du-modal ::-webkit-scrollbar-thumb:hover,#du-jobs::-webkit-scrollbar-thumb:hover,#du-jobs ::-webkit-scrollbar-thumb:hover,.du-dd::-webkit-scrollbar-thumb:hover{background:rgba(139,92,246,.6) padding-box}
        #du-panel ::-webkit-scrollbar-thumb:active,#du-modal ::-webkit-scrollbar-thumb:active,.du-dd::-webkit-scrollbar-thumb:active{background:#dc2626 padding-box}
        #du-panel ::-webkit-scrollbar-corner,#du-modal ::-webkit-scrollbar-corner,#du-jobs::-webkit-scrollbar-corner,.du-dd::-webkit-scrollbar-corner{background:transparent}
        #du-panel ::-webkit-scrollbar-button,#du-modal ::-webkit-scrollbar-button,#du-jobs::-webkit-scrollbar-button,.du-dd::-webkit-scrollbar-button{display:none;width:0;height:0}
        #du-jobs::-webkit-scrollbar{width:6px}
        #du-jobs::-webkit-scrollbar-thumb{border-width:1px}

        /* Foco: anel roxo no lugar do contorno padrão do navegador */
        #du-panel :focus,#du-modal :focus,.du-dd :focus,#du-jobs :focus,#du-toasts :focus{outline:none}
        #du-panel button:focus-visible,#du-panel [role="switch"]:focus-visible,#du-panel [tabindex]:focus-visible,#du-modal button:focus-visible,#du-jobs button:focus-visible,#du-toasts button:focus-visible{outline:2px solid rgba(139,92,246,.75)!important;outline-offset:2px}
        #${NAV_ID}:focus{outline:none}
        #${NAV_ID}:focus-visible{box-shadow:inset 0 0 0 2px rgba(139,92,246,.7)}

        /* Campos de texto */
        #du-panel input,#du-modal input{font-family:inherit;caret-color:#dc2626}
        #du-panel input::placeholder{color:#5d5d6b;opacity:1}
        #du-panel .du-search:focus-within{border-color:var(--acc)}
        #du-panel .du-input:hover{border-color:rgba(255,255,255,.14)}
        #du-panel .du-input:focus{border-color:var(--acc);box-shadow:0 0 0 3px rgba(139,92,246,.16)}
        #du-panel button,#du-modal button,#du-jobs button,#du-toasts button{font-family:inherit}

        /* Checkbox */
        .du-cb{-webkit-appearance:none;appearance:none;margin:0;flex:0 0 auto;width:18px;height:18px;border-radius:6px;border:1.5px solid rgba(255,255,255,.2);background:#08080b;cursor:pointer;display:inline-grid;place-content:center;transition:background .12s,border-color .12s,box-shadow .12s}
        .du-cb::before{content:"";width:10px;height:10px;background:#fff;transform:scale(0);transition:transform .12s;clip-path:polygon(14% 44%,0 65%,50% 100%,100% 16%,80% 0%,43% 62%)}
        .du-cb:hover{border-color:rgba(139,92,246,.7)}
        .du-cb:checked{background:#dc2626;border-color:#dc2626}
        .du-cb:checked::before{transform:scale(1)}
        .du-cb:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(139,92,246,.4)}
        #du-modal .mchk{user-select:none}
        #du-modal .mchk:hover .du-cb{border-color:rgba(139,92,246,.7)}

        /* Select (menu suspenso) */
        #du-panel .du-sel{display:flex;align-items:center;gap:8px;width:100%;margin:6px 0;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:#08080b;color:var(--txt);font-size:12px;font-weight:600;text-align:left;cursor:pointer;transition:border-color .12s,box-shadow .12s}
        #du-panel .du-sel:hover{border-color:rgba(255,255,255,.14)}
        #du-panel .du-sel.open{border-color:var(--acc);box-shadow:0 0 0 3px rgba(139,92,246,.16)}
        #du-panel .du-sel .sv{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        #du-panel .du-sel .chev{display:flex;color:var(--mut);transition:transform .15s,color .15s}
        #du-panel .du-sel.open .chev{transform:rotate(180deg);color:var(--acc)}
        .du-dd{position:fixed;z-index:2147483045;box-sizing:border-box;padding:5px;max-height:260px;overflow-y:auto;overflow-x:hidden;background:#101016;border:1px solid rgba(139,92,246,.35);border-radius:12px;box-shadow:0 18px 44px rgba(0,0,0,.6);font-family:var(--font-primary,"gg sans",system-ui,sans-serif);opacity:0;transform:translateY(-4px);transition:opacity .12s,transform .12s}
        .du-dd.on{opacity:1;transform:none}
        .du-dd .du-opt{display:flex;align-items:center;gap:8px;padding:9px 10px;margin:1px 0;border-radius:8px;font-size:12.5px;font-weight:600;color:#c9c9d1;cursor:pointer;user-select:none}
        .du-dd .du-opt.hl{background:rgba(255,255,255,.06);color:#fff}
        .du-dd .du-opt.sel{color:#fff;background:rgba(220,38,38,.18)}
        .du-dd .du-opt .ck{margin-left:auto;display:flex;color:#f87171;opacity:0}
        .du-dd .du-opt.sel .ck{opacity:1}

        /* Dica (substitui a tooltip nativa do atributo title) */
        #du-tip{position:fixed;left:0;top:0;z-index:2147483060;pointer-events:none;max-width:260px;padding:6px 9px;border-radius:8px;background:#17171f;border:1px solid rgba(139,92,246,.35);color:#ececed;font-size:11.5px;font-weight:600;line-height:1.35;box-shadow:0 10px 28px rgba(0,0,0,.55);font-family:var(--font-primary,"gg sans",system-ui,sans-serif);opacity:0;transform:translateY(3px);transition:opacity .1s,transform .1s}
        #du-tip.on{opacity:1;transform:none}
`;
      document.head.appendChild(s);
    }

    const TOAST_KIND = {
      ok: { c: '#3ba55d', b: 'rgba(59,165,93,.18)', i: 'check', t: 'Tudo certo' },
      err: { c: '#ed4245', b: 'rgba(237,66,69,.18)', i: 'alert', t: 'Erro' },
      inf: { c: '#dc2626', b: 'rgba(220,38,38,.18)', i: 'info', t: 'Aviso' },
      warn: { c: '#e0913a', b: 'rgba(224,145,58,.18)', i: 'alert', t: 'Atenção' },
    };
    let toastRoot = null;
    function toastsRoot() {
      if (!toastRoot || !toastRoot.isConnected) { toastRoot = document.getElementById('du-toasts') || el('div', { id: 'du-toasts' }); if (!toastRoot.isConnected) document.body.appendChild(toastRoot); }
      return toastRoot;
    }
    function toast(msg, type = 'ok', title) {
      const k = TOAST_KIND[type] || TOAST_KIND.ok;
      const life = type === 'err' ? 7000 : 4800;
      const t = el('div', { className: 'du-toast' });
      t.style.setProperty('--tc', k.c); t.style.setProperty('--tcb', k.b);
      t.innerHTML = `<span class="ti">${icon(k.i, 19)}</span>
        <div class="tc"><div class="tt">${esc(title || k.t)}</div><div class="tm">${esc(msg)}</div></div>
        <button class="tx" title="Fechar">${icon('x', 13)}</button>
        <div class="tbar" style="animation-duration:${life}ms"></div>`;
      const root = toastsRoot();
      root.appendChild(t);
      while (root.children.length > 4) root.firstElementChild.remove();
      requestAnimationFrame(() => t.classList.add('in'));
      let timer = setTimeout(close, life);
      const bar = t.querySelector('.tbar');
      function close() { clearTimeout(timer); t.classList.remove('in'); t.classList.add('out'); setTimeout(() => t.remove(), 240); }
      t.querySelector('.tx').onclick = close;
      t.addEventListener('mouseenter', () => { clearTimeout(timer); bar.style.animationPlayState = 'paused'; });
      t.addEventListener('mouseleave', () => { timer = setTimeout(close, 1500); bar.style.animationPlayState = 'running'; });
      return t;
    }
    function copy(text) { try { if (window.DiscordNative?.clipboard?.copy) window.DiscordNative.clipboard.copy(String(text)); else navigator.clipboard.writeText(String(text)); toast('Copiado'); } catch (_) { toast('Falha ao copiar', 'err'); } }
    const el = (tag, props = {}, kids = []) => { const n = document.createElement(tag); Object.assign(n, props); for (const c of [].concat(kids)) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); return n; };
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const initials = (name) => (name || '?').replace(/[^\w]/g, ' ').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';

    function duConfirm({ title, message, danger, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', requireCheck }) {
      return new Promise((resolve) => {
        const bg = el('div', { id: 'du-modalbg' });
        bg.innerHTML = `<div id="du-modal">
          <div class="mi ${danger ? 'danger' : ''}">${icon(danger ? 'alert' : 'shield', 22)}</div>
          <div class="mt">${esc(title)}</div>
          <div class="mm">${esc(message).replace(/\n/g, '<br>')}</div>
          ${requireCheck ? `<label class="mchk"><input type="checkbox" class="du-cb"><span>${esc(requireCheck)}</span></label>` : ''}
          <div class="macts"><button class="du-btn cancel">${esc(cancelLabel)}</button><button class="du-btn ${danger ? 'red' : 'acc'} ok" ${requireCheck ? 'disabled' : ''}>${esc(confirmLabel)}</button></div>
        </div>`;
        document.body.appendChild(bg);
        requestAnimationFrame(() => bg.classList.add('on'));
        const okBtn = bg.querySelector('.ok');
        if (requireCheck) bg.querySelector('input').onchange = (e) => { okBtn.disabled = !e.target.checked; };
        let settled = false;
        const onKey = (e) => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
          else if (e.key === 'Enter' && !okBtn.disabled && !(e.target && e.target.classList && e.target.classList.contains('cancel'))) { e.preventDefault(); e.stopPropagation(); done(true); }
        };
        const done = (v) => { if (settled) return; settled = true; document.removeEventListener('keydown', onKey, true); bg.classList.remove('on'); setTimeout(() => bg.remove(), 130); resolve(v); };
        document.addEventListener('keydown', onKey, true);
        bg.querySelector('.cancel').onclick = () => done(false);
        okBtn.onclick = () => done(true);
        bg.onclick = (e) => { if (e.target === bg) done(false); };
        (requireCheck ? bg.querySelector('.du-cb') : bg.querySelector('.cancel')).focus();
      });
    }

    // ---- Dicas personalizadas: troca o "title" nativo por uma dica no tema do plugin ----
    const TIP_ROOTS = '#du-panel,#du-modalbg,#du-jobs,#du-toasts';
    let tipEl = null, tipTarget = null, tipTimer = null;
    function tipNode() { if (!tipEl || !tipEl.isConnected) { tipEl = document.getElementById('du-tip') || el('div', { id: 'du-tip' }); if (!tipEl.isConnected) document.body.appendChild(tipEl); } return tipEl; }
    function hideTip() { clearTimeout(tipTimer); tipTarget = null; if (tipEl) tipEl.classList.remove('on'); }
    function showTip(t) {
      const text = t.getAttribute('data-du-tip'); if (!text) return;
      const n = tipNode(); n.textContent = text; n.classList.add('on');
      const r = t.getBoundingClientRect(), w = n.offsetWidth, h = n.offsetHeight;
      let x = r.left + r.width / 2 - w / 2, y = r.top - h - 8;
      if (y < 6) y = r.bottom + 8;
      x = Math.max(6, Math.min(window.innerWidth - w - 6, x));
      n.style.left = x + 'px'; n.style.top = y + 'px';
    }
    function initTooltips() {
      if (initTooltips.done) return; initTooltips.done = true;
      document.addEventListener('mouseover', (e) => {
        const tg = e.target && e.target.closest ? e.target : null;
        const root = tg && tg.closest(TIP_ROOTS);
        let t = root ? tg.closest('[title],[data-du-tip]') : null;
        if (t && !root.contains(t)) t = null;
        if (t && t.hasAttribute('title')) { const v = t.getAttribute('title'); t.removeAttribute('title'); if (v) t.setAttribute('data-du-tip', v); }
        if (t === tipTarget) return;
        hideTip();
        if (!t || !t.getAttribute('data-du-tip')) return;
        tipTarget = t;
        tipTimer = setTimeout(() => { if (tipTarget === t && t.isConnected) showTip(t); }, 350);
      }, true);
      document.addEventListener('pointerdown', hideTip, true);
      document.addEventListener('scroll', hideTip, true);
      window.addEventListener('blur', hideTip);
    }

    // ---- Imagens com fallback sem handlers inline (data-fb="remove|hide|src:URL|text:AB") ----
    function initImgFallback() {
      if (initImgFallback.done) return; initImgFallback.done = true;
      document.addEventListener('error', (e) => {
        const img = e.target;
        if (!img || img.tagName !== 'IMG' || !img.hasAttribute('data-fb')) return;
        const fb = img.getAttribute('data-fb');
        img.removeAttribute('data-fb');
        if (fb === 'remove') img.remove();
        else if (fb === 'hide') img.style.visibility = 'hidden';
        else if (fb.startsWith('src:')) img.src = fb.slice(4);
        else if (fb.startsWith('text:')) { const p = img.parentElement; if (p) p.textContent = fb.slice(5); }
      }, true);
    }

    // ---- Select personalizado (substitui o <select> nativo) ----
    const openSelects = new Set();
    function duSelect(options, value) {
      let cur = options.some((o) => o.value === value) ? value : options[0].value;
      const btn = el('button', { className: 'du-sel', type: 'button' });
      btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = `<span class="sv"></span><span class="chev">${icon('chevron', 16)}</span>`;
      const sv = btn.querySelector('.sv');
      const paint = () => { sv.textContent = (options.find((o) => o.value === cur) || options[0]).label; };
      paint();
      let dd = null, hl = -1;
      const api = { el: btn, onchange: null, get value() { return cur; }, set value(v) { if (options.some((o) => o.value === v)) { cur = v; paint(); } }, close: () => close() };
      const outside = (e) => { if (dd && !dd.contains(e.target) && !btn.contains(e.target)) close(); };
      const onScroll = (e) => { if (dd && !dd.contains(e.target)) close(); };
      const setHl = (i) => { if (!dd) return; hl = (i + options.length) % options.length; [...dd.children].forEach((n, k) => n.classList.toggle('hl', k === hl)); const n = dd.children[hl]; if (n) n.scrollIntoView({ block: 'nearest' }); };
      const onKey = (e) => {
        if (!dd) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setHl(hl + 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setHl(hl - 1); }
        else if (e.key === 'Home') { e.preventDefault(); setHl(0); }
        else if (e.key === 'End') { e.preventDefault(); setHl(options.length - 1); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (hl >= 0) choose(options[hl].value); }
        else if (e.key === 'Tab') close();
      };
      function close() {
        if (!dd) return;
        const d = dd; dd = null; openSelects.delete(api);
        btn.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
        d.classList.remove('on'); setTimeout(() => d.remove(), 120);
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('scroll', onScroll, true);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', close);
      }
      function choose(v) { const changed = v !== cur; cur = v; paint(); close(); btn.focus(); if (changed && api.onchange) api.onchange(cur); }
      function open() {
        if (dd) { close(); return; }
        dd = el('div', { className: 'du-dd' }); dd.setAttribute('role', 'listbox');
        options.forEach((o, i) => {
          const n = el('div', { className: 'du-opt' + (o.value === cur ? ' sel' : '') });
          n.setAttribute('role', 'option'); n.setAttribute('aria-selected', String(o.value === cur));
          n.innerHTML = `<span>${esc(o.label)}</span><span class="ck">${icon('check', 14)}</span>`;
          n.addEventListener('mouseenter', () => setHl(i));
          n.addEventListener('click', () => choose(o.value));
          dd.appendChild(n);
        });
        document.body.appendChild(dd);
        const r = btn.getBoundingClientRect();
        dd.style.width = r.width + 'px'; dd.style.left = r.left + 'px';
        const h = dd.offsetHeight, below = window.innerHeight - r.bottom;
        dd.style.top = (below >= h + 8 || below >= r.top ? r.bottom + 6 : Math.max(6, r.top - h - 6)) + 'px';
        btn.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); openSelects.add(api);
        requestAnimationFrame(() => { if (dd) dd.classList.add('on'); });
        setHl(Math.max(0, options.findIndex((o) => o.value === cur)));
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('scroll', onScroll, true);
        document.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', close);
      }
      btn.addEventListener('click', open);
      btn.addEventListener('keydown', (e) => { if (!dd && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); open(); } });
      return api;
    }

    const jobs = [];
    let jobSeq = 0, jobsEl = null, jobsPaintQueued = false;
    function jobsRoot() {
      if (!jobsEl || !jobsEl.isConnected) { jobsEl = document.getElementById('du-jobs') || el('div', { id: 'du-jobs' }); if (!jobsEl.isConnected) document.body.appendChild(jobsEl); }
      return jobsEl;
    }
    function paintJobs() {
      if (jobsPaintQueued) return;
      jobsPaintQueued = true;
      requestAnimationFrame(() => {
        jobsPaintQueued = false;
        const root = jobsRoot();
        root.classList.toggle('on', jobs.length > 0);
        for (const j of jobs) {
          if (!j.node || !j.node.isConnected) {
            j.node = el('div', { className: 'du-job' });
            j.node.innerHTML = `<div class="jh"><span class="ji">${icon(j.icon, 15)}</span><div class="jt"></div><button class="jx" title="Cancelar">${icon('x', 14)}</button></div><div class="jbar"><div class="jfill ind"></div></div><div class="jm"><div class="js"></div><div class="je"></div></div>`;
            j.node.querySelector('.jx').onclick = () => cancelJob(j);
            root.appendChild(j.node);
          }
          j.node.querySelector('.jt').textContent = j.title;
          j.node.querySelector('.js').textContent = j.status;
          j.node.querySelector('.je').textContent = jobEta(j);
          const f = j.node.querySelector('.jfill');
          if (j.total > 0) { f.className = 'jfill'; f.style.width = Math.min(100, Math.round(j.done / j.total * 100)) + '%'; }
          else f.className = 'jfill ind';
        }
      });
    }
    // Tempo restante: ritmo medido nos últimos ~2 min (pausas de limite deixam a estimativa mais longa).
    const fmtDur = (ms) => {
      const s = Math.max(1, Math.round(ms / 1000));
      if (s < 60) return `${s}s`;
      const m = Math.round(s / 60);
      if (m < 60) return `${m} min`;
      const h = Math.floor(m / 60), r = m % 60;
      return r ? `${h}h ${r}min` : `${h}h`;
    };
    function jobEta(j, now = Date.now()) {
      if (!j || !(j.total > 0) || j.done >= j.total || j.cancelled) return '';
      const s = j.samples; if (!s || s.length < 2) return '';
      const a = s[0], dd = j.done - a.d, dt = now - a.t;
      if (dd <= 0 || dt < 4000) return '';
      const left = (j.total - j.done) / (dd / dt);
      if (!isFinite(left) || left <= 0) return '';
      const txt = fmtDur(left);
      return `~${txt} ${txt === '1s' || txt === '1 min' ? 'restante' : 'restantes'}`;
    }
    function trackJobRate(j) {
      const now = Date.now(), s = j.samples || (j.samples = []);
      if (s.length && j.done < s[s.length - 1].d) s.length = 0; // contagem recomeçou
      if (!s.length || s[s.length - 1].d !== j.done) s.push({ t: now, d: j.done });
      while (s.length > 2 && now - s[0].t > 120000) s.shift();
    }
    setInterval(() => { if (jobs.length) paintJobs(); }, 5000);

    function cancelJob(j) { j.cancelled = true; j.status = 'Cancelando…'; try { if (j.onCancel) j.onCancel(); } catch (_) {} paintJobs(); }
    function startJob(title, iconName, status) {
      const j = { id: ++jobSeq, title, icon: iconName || 'zap', done: 0, total: 0, status: status || 'Iniciando…', cancelled: false, node: null, samples: [] };
      j.update = (done, total, st) => { j.done = done; j.total = total; if (st != null) j.status = st; trackJobRate(j); paintJobs(); };
      j.note = (st) => { j.status = st; paintJobs(); };
      j.end = () => { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); if (j.node) { j.node.remove(); j.node = null; } paintJobs(); };
      jobs.push(j); paintJobs();
      return j;
    }

    function runJob(title, iconName, status, fn) {
      const j = startJob(title, iconName, status);
      (async () => {
        try { await fn(j); }
        catch (e) { toast(e && e.message ? e.message : String(e), 'err', title); }
        finally { j.end(); }
      })();
      return j;
    }

    async function loadProfile() {
      const cached = cache.get('profile');
      const me = await req('/users/@me').catch(() => null);
      let user = me && me.ok && me.data ? me.data : cached;
      if (!user) return null;
      MY_ID = user.id;
      try {
        const pr = await req(`/users/${user.id}/profile?type=popout&with_mutual_guilds=false&with_mutual_friends=false&with_mutual_friends_count=false`);
        if (pr.ok && pr.data) {
          user = { ...user, badges: pr.data.badges || [], connected_accounts: pr.data.connected_accounts || [] };
          if (pr.data.user) { user.banner = user.banner || pr.data.user.banner; user.primary_guild = pr.data.user.primary_guild || user.primary_guild; }
        }
      } catch (_) {}
      cache.set('profile', user);
      return user;
    }
    async function loadFriends() { const r = await req('/users/@me/relationships').catch(() => null); if (r && r.ok && Array.isArray(r.data)) { const fr = r.data.filter((x) => x.type === 1); cache.set('friends', fr); return fr; } return cache.get('friends') || []; }
    async function loadGuilds() { const r = await req('/users/@me/guilds?limit=200&with_counts=true').catch(() => null); if (r && r.ok && Array.isArray(r.data)) { cache.set('guilds', r.data); return r.data; } return cache.get('guilds') || []; }
    async function loadDMs() { const r = await req('/users/@me/channels').catch(() => null); if (r && r.ok && Array.isArray(r.data)) return r.data.filter((c) => c.type === 1 || c.type === 3); return []; }

    // Sempre confere a conta logada agora (o usuário pode ter trocado de conta no cliente).
    async function resolveMe() {
      const u = currentUser();
      if (u && u.id) return (MY_ID = u.id);
      const r = await req('/users/@me').catch(() => null);
      if (r && r.ok && r.data && r.data.id) return (MY_ID = r.data.id);
      return MY_ID || null;
    }

    // Tipos de mensagem que o Discord não deixa apagar (docs.discord.food › Message Types › Deletable).
    const UNDELETABLE_TYPES = new Set([1, 2, 3, 4, 5, 21, 35, 64]);
    const canDeleteType = (m) => !UNDELETABLE_TYPES.has(Number(m.type) || 0);
    const minSnowflake = (list) => list.reduce((a, m) => (BigInt(m.id) < BigInt(a) ? m.id : a), list[0].id);

    // A busca responde 202 (código 110000) enquanto o índice do servidor não está pronto.
    async function searchRL(path, ctx) {
      for (let i = 0; i < 40; i++) {
        const r = await reqRL(path, undefined, ctx);
        if (r.cancelled) return r;
        const d = r.data || {};
        if (r.status === 202 || d.code === 110000) {
          let ra = Number(d.retry_after); if (!isFinite(ra) || ra <= 0) ra = 2;
          if (ctx && ctx.note) ctx.note(`O Discord está indexando as mensagens — tentando de novo em ${Math.ceil(ra)}s…`);
          await slCancel(Math.min(60000, ra * 1000 + 500), ctx);
          continue;
        }
        return r;
      }
      return { ok: false, status: 202, data: null };
    }

    const newDeleteState = () => ({ unarchived: new Set(), noUnarchive: new Set() });
    async function unarchiveThread(cid, ctx, st) {
      if (st.noUnarchive.has(cid)) return false;
      const r = await reqRL(`/channels/${cid}`, { method: 'PATCH', json: { archived: false } }, ctx);
      if (r.ok) { st.unarchived.add(cid); return true; }
      st.noUnarchive.add(cid);
      return false;
    }
    async function rearchiveThreads(st) {
      for (const cid of st.unarchived) { try { await reqRL(`/channels/${cid}`, { method: 'PATCH', json: { archived: true } }); } catch (_) {} }
      st.unarchived.clear();
    }

    // 'deleted' = apagada · 'gone' = já não existia · 'skip' = impossível apagar · 'retry' = falha temporária
    async function deleteOne(cid, mid, ctx, lim, st) {
      for (let tries = 0; tries < 2; tries++) {
        const r = await reqRL(`/channels/${cid}/messages/${mid}`, { method: 'DELETE' }, ctx, lim);
        if (r.cancelled) return 'retry';
        if (r.ok || r.status === 204) return 'deleted';
        const code = r.data && r.data.code;
        if (r.status === 404 || code === 10008) return 'gone';
        if (code === 50083 && st && tries === 0 && (await unarchiveThread(cid, ctx, st))) continue; // thread arquivada
        if (r.status === 400 || r.status === 403) return 'skip';
        return 'retry';
      }
      return 'skip';
    }

    async function deleteMyMessagesInChannel(cid, ctx) {
      const me = await resolveMe();
      if (!me) throw new Error('não consegui identificar sua conta — aguarde o Discord carregar');
      const lim = limiter(420), st = newDeleteState();
      let del = 0, skipped = 0, scanned = 0, before = null;
      const retry = [];
      const paint = () => { if (ctx && ctx.update) ctx.update(del, 0, `${del} apagada(s) · ${scanned} verificadas` + (skipped ? ` · ${skipped} ignorada(s)` : '')); };
      const handle = async (id) => {
        const res = await deleteOne(cid, id, ctx, lim, st);
        if (res === 'deleted') del++;
        else if (res === 'skip') skipped++;
        else if (res === 'retry' && !(ctx && ctx.cancelled)) return false;
        paint();
        await slCancel(lim.d, ctx);
        return true;
      };
      try {
        while (!(ctx && ctx.cancelled)) {
          let url = `/channels/${cid}/messages?limit=100`; if (before) url += `&before=${before}`;
          const r = await reqRL(url, undefined, ctx, lim);
          if (r.cancelled) break;
          if (!r.ok) {
            if (!before) throw new Error(`não foi possível ler o canal (${r.status}${r.data && r.data.message ? ': ' + r.data.message : ''})`);
            break;
          }
          const msgs = Array.isArray(r.data) ? r.data.filter((m) => m && m.id) : [];
          if (!msgs.length) break;
          scanned += msgs.length;
          for (const m of msgs) {
            if (ctx && ctx.cancelled) break;
            if (!m.author || m.author.id !== me) continue;
            if (!canDeleteType(m)) { skipped++; continue; }
            if (!(await handle(m.id))) retry.push(m.id);
          }
          paint();
          before = minSnowflake(msgs);
          if (msgs.length < 100) break;
        }
        // Segunda chance para as que falharam por erro temporário.
        for (const id of retry) { if (ctx && ctx.cancelled) break; if (!(await handle(id))) skipped++; }
      } finally { await rearchiveThreads(st); }
      return { deleted: del, skipped };
    }

    // Busca de servidor (/guilds/{id}) ou de DM/grupo (/channels/{id}) — docs.discord.food › Search Messages.
    const deleteMyMessagesInGuild = (gid, ctx) => deleteMyMessagesBySearch(`/guilds/${gid}`, ctx, { nsfw: true });
    async function deleteMyMessagesBySearch(scope, ctx, opts = {}) {
      const me = await resolveMe();
      if (!me) throw new Error('não consegui identificar sua conta — aguarde o Discord carregar');
      const lims = new Map();
      const limFor = (cid) => { let l = lims.get(cid); if (!l) { l = limiter(420); lims.set(cid, l); } return l; };
      const st = newDeleteState();
      // IDs já resolvidos. O índice da busca demora para refletir exclusões, então
      // mensagens já apagadas continuam aparecendo por um tempo — elas são ignoradas aqui.
      const resolved = new Set();
      let del = 0, skipped = 0, total = 0;
      const cancelled = () => !!(ctx && ctx.cancelled);
      const paint = () => { const t = Math.max(total, del + skipped); if (ctx && ctx.update) ctx.update(del + skipped, t, `${del} de ~${t} apagada(s)` + (skipped ? ` · ${skipped} ignorada(s)` : '') + '…'); };

      try {
        for (let pass = 0; !cancelled(); pass++) {
          let maxId = null, attempted = 0, deep = false;
          // Pagina da mais nova para a mais antiga usando max_id (sem o limite de 9975 do offset).
          for (;;) {
            if (cancelled()) break;
            let url = `${scope}/messages/search?author_id=${me}${opts.nsfw ? '&include_nsfw=true' : ''}&sort_by=timestamp&sort_order=desc&limit=25`;
            if (maxId) url += `&max_id=${maxId}`;
            const r = await searchRL(url, ctx);
            if (r.cancelled) break;
            if (!r.ok) {
              if (pass === 0 && !maxId) { const e = new Error(`a busca do Discord falhou (${r.status}${r.data && r.data.message ? ': ' + r.data.message : ''})`); e.searchFailed = true; throw e; }
              break;
            }
            const d = r.data || {};
            if (d.doing_deep_historical_index) deep = true;
            const page = (Array.isArray(d.messages) ? d.messages.flat() : []).filter((m) => m && m.id);
            if (!page.length) break;
            if (pass === 0 && !maxId) total = Math.max(total, Number(d.total_results) || 0);
            maxId = minSnowflake(page);

            const byChan = new Map();
            for (const m of page) {
              if (resolved.has(m.id) || !m.author || m.author.id !== me) continue;
              if (!canDeleteType(m)) { resolved.add(m.id); skipped++; continue; }
              const cid = m.channel_id;
              if (!byChan.has(cid)) byChan.set(cid, []);
              byChan.get(cid).push(m);
              attempted++;
            }
            if (!byChan.size) { paint(); continue; }

            await pool([...byChan.entries()], 3, async ([cid, list]) => {
              const lim = limFor(cid);
              for (const m of list) {
                if (cancelled()) return;
                const res = await deleteOne(cid, m.id, ctx, lim, st);
                if (res === 'deleted') { del++; resolved.add(m.id); }
                else if (res === 'gone') resolved.add(m.id);
                else if (res === 'skip') { skipped++; resolved.add(m.id); }
                paint();
                await slCancel(lim.d, ctx);
              }
            }, ctx);
            await slCancel(500, ctx);
          }
          if (cancelled()) break;
          // Passada sem nada novo = terminou. Senão espera o índice atualizar e confere de novo
          // (pega as que falharam e as que o índice ainda não mostrava).
          if (!attempted && !deep) break;
          if (pass >= (deep ? 20 : 4)) break;
          if (ctx && ctx.note) ctx.note(deep ? 'O Discord ainda está indexando mensagens antigas — conferindo de novo…' : `Conferindo se sobrou alguma… (${del} apagada(s))`);
          await slCancel(deep ? 15000 : 5000, ctx);
        }
      } finally { await rearchiveThreads(st); }
      return { deleted: del, skipped };
    }

    const dmName = (c) => c.name || (Array.isArray(c.recipients) && c.recipients.length ? c.recipients.map((u) => u.global_name || u.username).join(', ') : 'DM');

    // Conta quantas mensagens suas existem numa DM (1 busca). null = não deu pra saber (índice/erro).
    async function countMine(cid, me, ctx) {
      for (let i = 0; i < 4; i++) {
        const r = await reqRL(`/channels/${cid}/messages/search?author_id=${me}&limit=1`, undefined, ctx);
        if (r.cancelled) return null;
        const d = r.data || {};
        if (r.status === 202 || d.code === 110000) { let ra = Number(d.retry_after); if (!isFinite(ra) || ra <= 0) ra = 2; await slCancel(Math.min(15000, ra * 1000 + 500), ctx); continue; }
        if (!r.ok) return null;
        return Number(d.total_results) || 0;
      }
      return null;
    }

    // Apaga suas mensagens em várias DMs/grupos: conta tudo antes (para o progresso e o tempo restante),
    // depois limpa uma DM por vez pela busca; se a busca falhar numa DM, lê o histórico inteiro dela.
    async function deleteMyMessagesInDMs(dms, ctx) {
      const me = await resolveMe();
      if (!me) throw new Error('não consegui identificar sua conta — aguarde o Discord carregar');
      const cancelled = () => !!(ctx && ctx.cancelled);
      const counts = new Map();
      let counted = 0;
      if (ctx && ctx.update) ctx.update(0, 0, `Contando mensagens… 0 de ${dms.length} DM(s)`);
      await pool(dms, 2, async (c) => {
        counts.set(c.id, await countMine(c.id, me, ctx));
        counted++;
        if (ctx && ctx.update) ctx.update(0, 0, `Contando mensagens… ${counted} de ${dms.length} DM(s)`);
      }, ctx);
      const out = { deleted: 0, skipped: 0, dms: 0, failed: 0 };
      if (cancelled()) return out;
      // DMs sem mensagem sua ficam de fora; as que não deu pra contar entram mesmo assim.
      const todo = dms.filter((c) => counts.get(c.id) !== 0);
      let grand = todo.reduce((a, c) => a + (counts.get(c.id) || 0), 0), base = 0;
      for (let i = 0; i < todo.length && !cancelled(); i++) {
        const c = todo[i], name = dmName(c), expected = counts.get(c.id) || 0;
        let last = 0;
        const sub = {
          get cancelled() { return cancelled(); },
          update(d, t, st) {
            last = d;
            if (base + d > grand) grand = base + d;
            if (ctx && ctx.update) ctx.update(base + d, grand, `DM ${i + 1}/${todo.length} · ${name} — ${st || ''}`);
          },
          note(st) { if (ctx && ctx.note) ctx.note(`DM ${i + 1}/${todo.length} · ${name} — ${st}`); },
        };
        let res;
        try { res = await deleteMyMessagesBySearch(`/channels/${c.id}`, sub); }
        catch (e) {
          if (!(e && e.searchFailed)) { out.failed++; continue; }
          try { res = await deleteMyMessagesInChannel(c.id, sub); } catch (_) { out.failed++; continue; }
        }
        out.deleted += res.deleted; out.skipped += res.skipped; out.dms++;
        // Avança a base pelo maior entre o esperado e o que foi visto, para a barra nunca voltar.
        base += Math.max(expected, last, res.deleted + res.skipped);
        if (base > grand) grand = base;
        if (ctx && ctx.update) ctx.update(base, grand, `${out.deleted} apagada(s) em ${i + 1} de ${todo.length} DM(s)`);
      }
      return out;
    }
    const deleteSummary = (res, where) => `${res.deleted} mensagem(ns) apagada(s)${where ? ' ' + where : ''}.` + (res.skipped ? ` ${res.skipped} não pôde(puderam) ser apagada(s) (mensagem de sistema ou sem permissão).` : '');

    const NSET = (window.__DU_SETTINGS__ = window.__DU_SETTINGS__ || {});
    const outbox = (window.__DU_OUTBOX__ = window.__DU_OUTBOX__ || []);
    const sendNative = (type, data) => { try { outbox.push(data !== undefined ? { type, data } : { type }); } catch (_) {} };
    const setNative = (key, val) => { NSET[key] = val; sendNative('settings', NSET); };

    const CDN_HOST = /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//i;
    // Só recursos de perfil/servidor: o CDN aceita trocar o formato pela extensão.
    // Anexos (/attachments/) ficam de fora — trocar .gif por .png quebra o link (404).
    const FREEZE_PATH = /^\/(avatars|icons|banners|emojis|role-icons|guild-tag-badges|clan-badges|app-icons|avatar-decoration-presets|guilds\/\d+\/users\/\d+\/(avatars|banners))\//i;
    function staticize(url) {
      if (typeof url !== 'string' || !CDN_HOST.test(url)) return url;
      let u; try { u = new URL(url); } catch (_) { return url; }
      if (!FREEZE_PATH.test(u.pathname)) return url;
      let changed = false;
      if (/\.gif$/i.test(u.pathname)) { u.pathname = u.pathname.replace(/\.gif$/i, '.png'); changed = true; }
      if (u.searchParams.get('animated') === 'true') { u.searchParams.set('animated', 'false'); changed = true; }
      if (u.searchParams.get('passthrough') === 'true') { u.searchParams.set('passthrough', 'false'); changed = true; }
      return changed ? u.toString() : url;
    }
    const staticizeSrcset = (v) => (typeof v !== 'string' ? v : v.split(',').map((part) => { const p = part.trim().split(/\s+/); if (p[0]) p[0] = staticize(p[0]); return p.join(' '); }).join(', '));
    let freezeObs = null;
    function freezeImg(img) {
      const cur = img.getAttribute('src');
      const next = staticize(cur);
      if (next !== cur) img.setAttribute('src', next);
      const ss = img.getAttribute('srcset');
      if (ss) { const nss = staticizeSrcset(ss); if (nss !== ss) img.setAttribute('srcset', nss); }
    }
    function freezeSweep(root) {
      if (root.tagName === 'IMG') { freezeImg(root); return; }
      if (!root.querySelectorAll) return;
      for (const img of root.querySelectorAll('img')) freezeImg(img);
    }
    function setFreezeAnims(on) {
      if (!on) { if (freezeObs) { freezeObs.disconnect(); freezeObs = null; } return; }
      if (freezeObs) return;
      if (!document.body) throw new Error('a página ainda não carregou');
      freezeSweep(document.body);
      freezeObs = new MutationObserver((muts) => {
        for (const m of muts) {
          if (m.type === 'attributes') { if (m.target.tagName === 'IMG') freezeImg(m.target); continue; }
          for (const n of m.addedNodes) if (n.nodeType === 1) freezeSweep(n);
        }
      });
      freezeObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset'] });
    }

    const OPTS = [
      { key: 'disblock', icon: 'wand', label: 'Disblock Origin', desc: 'Oculta anúncios, promoções e Nitro', css: () => window.__DU_DISBLOCK_CSS__ || '' },
      // iteration-count:1 é essencial: sem ele, animações infinitas (spinners, "digitando…") rodariam 1000x/s.
      { key: 'noanim', icon: 'zap', label: 'Desativar animações', desc: 'Corta transições e animações — interface mais rápida', css: () => '*,*::before,*::after{animation-duration:1ms!important;animation-delay:0ms!important;animation-iteration-count:1!important;transition-duration:1ms!important;transition-delay:0ms!important;scroll-behavior:auto!important}#du-jobs .du-job .jfill.ind{animation-duration:1.1s!important;animation-iteration-count:infinite!important}' },
      { key: 'freezeanim', icon: 'pause', label: 'Congelar imagens animadas', desc: 'Avatares, emojis e ícones GIF viram estáticos — recarregue (Ctrl+R) para reverter', run: setFreezeAnims },
      { key: 'nodeco', icon: 'sparkles', label: 'Ocultar decorações animadas', desc: 'Some nameplates, molduras e coletáveis — bem mais leve', css: () => '[class*="avatarDecoration"],[class*="nameplate"],[class*="Nameplate"],[class*="collectible"],[class*="Collectible"],[class*="profileEffect"],[class*="ProfileEffect"]{display:none!important}' },
      { key: 'noblur', icon: 'droplet', label: 'Desativar desfoque (blur)', desc: 'Remove backdrop-filter — reduz uso da GPU', css: () => '*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}' },
      { key: 'nomembers', icon: 'list', label: 'Ocultar lista de membros', desc: 'Deixa de desenhar centenas de avatares e presenças em servidores grandes', css: () => '[class*="membersWrap"]{display:none!important}' },
      { key: 'notrack', group: 'priv', icon: 'shield', label: 'Bloquear telemetria', desc: 'Barra o envio de estatísticas de uso (science/metrics) e de relatórios de erro (Sentry)', run: (on) => setNetRule('notrack', on) },
      { key: 'silenttyping', group: 'priv', icon: 'eyeOff', label: 'Não enviar "digitando…"', desc: 'Ninguém vê que você está digitando — você continua vendo os outros', run: (on) => setNetRule('silenttyping', on) },
    ];
    const OPT_GROUPS = [[undefined, 'Deixar o Discord mais leve'], ['priv', 'Privacidade']];

    const optKey = (k) => 'DiscordUtils.opt.' + k;
    const optState = () => (NSET.opts && typeof NSET.opts === 'object' ? NSET.opts : (NSET.opts = {}));
    const optEnabled = (k) => {
      const s = optState();
      if (Object.prototype.hasOwnProperty.call(s, k)) return s[k] === true;
      try { return localStorage.getItem(optKey(k)) === '1'; } catch (_) { return false; }
    };
    function setOptEnabled(k, on) {
      optState()[k] = !!on;
      setNative('opts', optState());
      try { localStorage.setItem(optKey(k), on ? '1' : '0'); } catch (_) {}
    }

    let disblockAsked = 0;
    function applyOpt(o, on, silent) {
      if (o.css) {
        const id = 'du-opt-' + o.key;
        let st = document.getElementById(id);
        if (on) {
          const css = o.css();
          if (!css) {
            // Disblock ainda não baixado: pede ao inject.js; ele avisa (evento du-disblock) quando chegar.
            if (o.key === 'disblock') { if (Date.now() - disblockAsked > 60000) { disblockAsked = Date.now(); sendNative('disblock'); } if (!silent) toast('Baixando o tema… ele liga sozinho quando terminar.', 'inf', o.label); return true; }
            if (!silent) toast('CSS indisponível — reinstale o plugin.', 'err'); return false;
          }
          if (!st) { st = document.createElement('style'); st.id = id; document.head.appendChild(st); }
          if (st.textContent !== css) st.textContent = css;
        }
        else if (st) { st.remove(); }
      }
      if (o.run) { try { o.run(on); } catch (e) { if (!silent) toast(e && e.message ? e.message : String(e), 'err', o.label); return false; } }
      return true;
    }
    function applyEnabledOpts() { for (const o of OPTS) if (optEnabled(o.key)) applyOpt(o, true, true); guardOpts(); }

    let optGuard = null, optGuardTimer = null;
    function guardOpts() {
      if (optGuard || !document.head) return;
      optGuard = new MutationObserver(() => {
        if (optGuardTimer) return;
        optGuardTimer = setTimeout(() => {
          optGuardTimer = null;
          for (const o of OPTS) if (o.css && optEnabled(o.key) && !document.getElementById('du-opt-' + o.key)) applyOpt(o, true, true);
        }, 400);
      });
      try { optGuard.observe(document.head, { childList: true }); } catch (_) {}
    }

    try { applyEnabledOpts(); } catch (_) {}
    window.addEventListener('du-disblock', () => {
      const o = OPTS.find((x) => x.key === 'disblock');
      if (o && optEnabled('disblock')) applyOpt(o, true, true);
    });

    async function closeAllDMs() {
      if (!(await duConfirm({ title: 'Fechar todas as DMs', message: 'Fecha todas as conversas diretas abertas. As mensagens NÃO são apagadas — só somem da sua lista.\nGrupos não são mexidos (fechar um grupo = sair dele).', danger: true, confirmLabel: 'Fechar todas', requireCheck: 'Entendo' }))) return;
      // Só DMs 1:1 — DELETE em grupo (tipo 3) faz você SAIR do grupo.
      const dms = (await loadDMs()).filter((c) => c.type === 1);
      if (!dms.length) { toast('Você não tem nenhuma DM aberta.', 'inf'); return; }
      runJob('Fechando todas as DMs', 'x', `${dms.length} conversa(s)`, async (job) => {
        let done = 0;
        await pool(dms, 5, async (dm) => {
          const r = await reqRL(`/channels/${dm.id}`, { method: 'DELETE' }, job);
          if (r.ok || r.status === 200) done++;
          job.update(done, dms.length, `${done} de ${dms.length} fechada(s)…`);
        }, job);
        toast(`${done} de ${dms.length} conversa(s) fechada(s).`, job.cancelled ? 'inf' : 'ok', job.cancelled ? 'Cancelado' : 'DMs fechadas');
      });
    }
    async function muteAllServers() {
      if (!(await duConfirm({ title: 'Silenciar todos', message: 'Silenciar TODOS os servidores permanentemente?', confirmLabel: 'Silenciar todos' }))) return;
      const gs = await loadGuilds();
      if (!gs.length) { toast('Nenhum servidor encontrado.', 'inf'); return; }
      runJob('Silenciando servidores', 'bellOff', `${gs.length} servidor(es)`, async (job) => {
        let done = 0;
        await pool(gs, 5, async (g) => {
          const r = await reqRL(`/users/@me/guilds/${g.id}/settings`, { method: 'PATCH', json: { muted: true, mute_config: { selected_time_window: -1, end_time: null } } }, job);
          if (r.ok) done++;
          job.update(done, gs.length, `${done} de ${gs.length} silenciado(s)…`);
        }, job);
        toast(`${done} de ${gs.length} servidor(es) silenciado(s).`, job.cancelled ? 'inf' : 'ok', job.cancelled ? 'Cancelado' : 'Servidores silenciados');
      });
    }

    function statRow(iconName, label, value, click) {
      const row = el('div', { className: 'du-stat' + (click ? ' click' : '') });
      row.innerHTML = `<span class="si">${icon(iconName, 17)}</span><span class="sl">${esc(label)}</span><span class="sv">${value === undefined ? '…' : esc(value)}</span>`;
      return { row, val: row.querySelector('.sv') };
    }

    function renderProfileInto(body, u) {
      body.innerHTML = '';
      body.appendChild(updateSlot());
      const banner = bannerUrl(u.id, u.banner);
      const bn = el('div', { className: 'pf-banner' });
      if (banner) bn.style.backgroundImage = `url("${banner}")`;
      else if (u.banner_color) bn.style.background = u.banner_color;
      body.appendChild(bn);

      const av = el('div', { className: 'pf-av' });
      av.innerHTML = `<img src="${avatarUrl(u.id, u.avatar, 160)}" data-fb="src:${defAvatar(u.id)}" alt="">`;
      body.appendChild(av);

      const tag = u.primary_guild || u.clan;
      const tagHtml = tag && tag.identity_enabled && tag.tag ? `<span class="pf-tag">${tag.badge ? `<img src="${tagBadgeUrl(tag.identity_guild_id, tag.badge)}" data-fb="remove" alt="">` : ''}${esc(tag.tag)}</span>` : '';
      body.appendChild(el('div', { className: 'pf-nm', innerHTML: `${esc(u.global_name || u.username)}${tagHtml}` }));
      body.appendChild(el('div', { className: 'pf-un', innerHTML: `@${esc(u.username)}${u.discriminator && u.discriminator !== '0' ? '#' + esc(u.discriminator) : ''}` }));

      const badges = Array.isArray(u.badges) ? u.badges : [];
      if (badges.length) {
        const bw = el('div', { className: 'pf-badges' });
        for (const b of badges) { const url = badgeIconUrl(b); if (!url) continue; const img = el('img', { src: url, title: b.description || b.id, alt: b.description || '' }); img.onerror = () => img.remove(); bw.appendChild(img); }
        body.appendChild(bw);
      }

      const nums = el('div', { className: 'pf-nums' });
      nums.innerHTML = `<div class="pf-num"><div class="n" data-k="friends">…</div><div class="l">Amigos</div></div><div class="pf-num"><div class="n" data-k="guilds">…</div><div class="l">Servidores</div></div><div class="pf-num"><div class="n" data-k="dms">…</div><div class="l">DMs</div></div>`;
      body.appendChild(nums);

      body.appendChild(el('div', { className: 'du-sec' }, 'Detalhes'));
      const idR = statRow('hash', 'ID', u.id, true); idR.row.title = 'Copiar ID'; idR.row.onclick = () => copy(u.id); body.appendChild(idR.row);
      body.appendChild(statRow('calendar', 'Criado', snowStr(u.id)).row);
      body.appendChild(statRow('shield', 'MFA', u.mfa_enabled ? 'Ativado' : 'Inativo').row);

      body.appendChild(el('div', { className: 'du-sec' }, 'Links'));
      for (const [label, url] of [['Website', 'https://autoquest.squareweb.app/'], ['Discord', 'https://discord.gg/AutoQuest']]) {
        const b = el('button', { className: 'du-btn' }); b.innerHTML = `<span style="display:flex">${icon('link', 16)}</span>${esc(label)}`; b.onclick = () => window.open(url, '_blank'); body.appendChild(b);
      }

      (async () => { const [fr, gs, dms] = await Promise.all([loadFriends(), loadGuilds(), loadDMs()]); const set = (k, v) => { const n = body.querySelector(`[data-k="${k}"]`); if (n) n.textContent = v; }; set('friends', fr.length); set('guilds', gs.length); set('dms', dms.length); })();
    }
    async function renderPainel(body) {
      body.innerHTML = '';
      const cached = cache.get('profile');
      if (cached) { MY_ID = cached.id; renderProfileInto(body, cached); }
      else body.innerHTML = `<div class="du-hint" style="text-align:center;padding:30px 0">Carregando perfil…</div>`;
      const fresh = await loadProfile();
      if (fresh) { MY_ID = fresh.id; renderProfileInto(body, fresh); }
      else if (!cached) body.innerHTML = `<div class="du-hint" style="text-align:center;padding:30px 0">Não foi possível carregar o perfil.<br>Aguarde o Discord terminar de abrir.</div>`;
    }

    function buildListTab(body, placeholder) {
      body.innerHTML = '';
      const search = el('div', { className: 'du-search' }); search.innerHTML = `${icon('search', 16)}<input type="text" placeholder="${esc(placeholder)}" spellcheck="false" autocomplete="off">`;
      const input = search.querySelector('input');
      const count = el('div', { className: 'du-cnt' }, 'Carregando…');
      const listWrap = el('div');
      body.appendChild(search); body.appendChild(count); body.appendChild(listWrap);
      input.addEventListener('input', () => { const q = input.value.toLowerCase(); let shown = 0; listWrap.querySelectorAll('.du-li').forEach((row) => { const hit = (row.dataset.search || '').includes(q); row.style.display = hit ? '' : 'none'; if (hit) shown++; }); count.textContent = `${shown} de ${listWrap.querySelectorAll('.du-li').length}`; });
      return { count, listWrap };
    }

    async function renderAmigos(body) {
      const { count, listWrap } = buildListTab(body, 'Buscar amigo por nome ou ID…');
      const friends = await loadFriends(); MY_ID = MY_ID || (cache.get('profile') || {}).id;
      count.textContent = `${friends.length} amigo(s)`;
      if (!friends.length) { listWrap.innerHTML = `<div class="du-hint" style="text-align:center;padding:24px 0">Nenhum amigo encontrado.</div>`; return; }
      listWrap.innerHTML = friends.map((x) => { const u = x.user, nm = esc(u.global_name || u.username);
        return `<div class="du-li" data-search="${esc((u.global_name || '') + ' ' + u.username + ' ' + u.id).toLowerCase()}">
          <div class="av"><img src="${avatarUrl(u.id, u.avatar, 80, false)}" data-fb="text:${esc(initials(u.username))}" alt=""></div>
          <div class="inf"><div class="nm">${nm}</div><div class="sb">${esc(u.id)}</div></div>
          <div class="ac"><button class="du-ib red" data-a="rmf" data-id="${u.id}" data-nm="${nm}" title="Remover amizade">${icon('userMinus', 15)}</button>
          <button class="du-ib warn" data-a="dmf" data-id="${u.id}" data-nm="${nm}" title="Limpar mensagens da DM">${icon('trash', 15)}</button></div></div>`; }).join('');
      listWrap.onclick = async (e) => {
        const b = e.target.closest('[data-a]'); if (!b) return; const id = b.dataset.id, row = b.closest('.du-li');
        if (b.dataset.a === 'rmf') {
          if (!(await duConfirm({ title: 'Remover amizade', message: `Remover ${b.dataset.nm} dos seus amigos?`, danger: true, confirmLabel: 'Remover' }))) return;
          const r = await req(`/users/@me/relationships/${id}`, { method: 'DELETE' }); if (r.ok || r.status === 204) { row.remove(); toast('Amigo removido'); } else toast('Erro ' + r.status, 'err');
        } else if (b.dataset.a === 'dmf') {
          if (!(await duConfirm({ title: 'Limpar mensagens', message: `Apagar TODAS as suas mensagens na DM com ${b.dataset.nm}?\nIsso é irreversível.`, danger: true, confirmLabel: 'Apagar', requireCheck: 'Entendo que não dá pra desfazer' }))) return;
          runJob(`Limpando DM · ${b.dataset.nm}`, 'trash', 'Abrindo a conversa…', async (job) => {
            const open = await req('/users/@me/channels', { method: 'POST', json: { recipients: [id] } });
            if (!open.ok) throw new Error('não foi possível abrir a DM');
            const res = await deleteMyMessagesInChannel(open.data.id, job);
            toast(deleteSummary(res, `na DM com ${b.dataset.nm}`), job.cancelled ? 'inf' : 'ok', job.cancelled ? 'Cancelado' : 'DM limpa');
          });
        }
      };
    }

    async function renderServidores(body) {
      const { count, listWrap } = buildListTab(body, 'Buscar servidor por nome ou ID…');
      const guilds = await loadGuilds(); MY_ID = MY_ID || (cache.get('profile') || {}).id;

      guilds.sort((a, b) => (a.owner ? 1 : 0) - (b.owner ? 1 : 0));
      // Estado real de "silenciado" vem do store de configurações de servidor do próprio Discord.
      let gss = null; try { gss = findByMethods('isMuted', 'isChannelMuted', 'getMuteConfig'); } catch (_) {}
      const isMutedG = (gid) => { try { return !!(gss && gss.isMuted(gid)); } catch (_) { return false; } };
      count.textContent = `${guilds.length} servidor(es)`;
      if (!guilds.length) { listWrap.innerHTML = `<div class="du-hint" style="text-align:center;padding:24px 0">Nenhum servidor encontrado.</div>`; return; }
      listWrap.innerHTML = guilds.map((gd) => { const nm = esc(gd.name), ic = iconUrl(gd.id, gd.icon, 96, false), init = esc(initials(gd.name));
        const avH = ic ? `<div class="av sq"><img src="${ic}" data-fb="text:${init}" alt=""></div>` : `<div class="av sq">${init}</div>`;
        const mc = gd.approximate_member_count != null ? `${gd.approximate_member_count} membros` : snowStr(gd.id);
        const leaveBtn = gd.owner ? '' : `<button class="du-ib red" data-a="lv" data-id="${gd.id}" data-nm="${nm}" title="Sair do servidor">${icon('door', 15)}</button>`;
        return `<div class="du-li" data-search="${esc(gd.name + ' ' + gd.id).toLowerCase()}">${avH}
          <div class="inf"><div class="nm">${nm}${gd.owner ? '<span class="owner">DONO</span>' : ''}</div><div class="sb">${mc}</div></div>
          <div class="ac">${leaveBtn}
          <button class="du-ib warn" data-a="dgs" data-id="${gd.id}" data-nm="${nm}" title="Limpar minhas mensagens">${icon('trash', 15)}</button>
          <button class="du-ib${isMutedG(gd.id) ? ' on' : ''}" data-a="mg" data-id="${gd.id}" data-du-tip="${isMutedG(gd.id) ? 'Reativar notificações' : 'Silenciar servidor'}">${icon('bellOff', 15)}</button></div></div>`; }).join('');
      listWrap.onclick = async (e) => {
        const b = e.target.closest('[data-a]'); if (!b) return; const id = b.dataset.id, row = b.closest('.du-li');
        if (b.dataset.a === 'lv') {
          if (!(await duConfirm({ title: 'Sair do servidor', message: `Sair de "${b.dataset.nm}"?`, danger: true, confirmLabel: 'Sair' }))) return;
          const r = await req(`/users/@me/guilds/${id}`, { method: 'DELETE' }); if (r.ok || r.status === 204) { row.remove(); toast('Saiu do servidor'); } else toast('Erro ' + r.status, 'err');
        } else if (b.dataset.a === 'mg') {
          const on = b.classList.contains('on'); const r = await req(`/users/@me/guilds/${id}/settings`, { method: 'PATCH', json: { muted: !on, mute_config: on ? null : { selected_time_window: -1, end_time: null } } });
          if (r.ok) { b.classList.toggle('on', !on); b.setAttribute('data-du-tip', on ? 'Silenciar servidor' : 'Reativar notificações'); hideTip(); toast(on ? 'Notificações reativadas' : 'Servidor silenciado'); } else toast('Erro ' + r.status, 'err');
        } else if (b.dataset.a === 'dgs') {
          if (!(await duConfirm({ title: 'Limpar mensagens', message: `Apagar TODAS as suas mensagens em "${b.dataset.nm}"?\nÉ irreversível e pode demorar.`, danger: true, confirmLabel: 'Apagar', requireCheck: 'Entendo que não dá pra desfazer' }))) return;
          runJob(`Limpando mensagens · ${b.dataset.nm}`, 'trash', 'Procurando mensagens…', async (job) => {
            const res = await deleteMyMessagesInGuild(id, job);
            toast(deleteSummary(res, `em "${b.dataset.nm}"`), job.cancelled ? 'inf' : 'ok', job.cancelled ? 'Cancelado' : 'Servidor limpo');
          });
        }
      };
    }

    function renderOtimizacoes(body) {
      body.innerHTML = '';
      for (const [g, title] of OPT_GROUPS) {
        body.appendChild(el('div', { className: 'du-sec' }, title));
        for (const o of OPTS.filter((x) => x.group === g)) {
          const row = el('div', { className: 'du-tg' + (optEnabled(o.key) ? ' on' : '') });
          row.setAttribute('role', 'switch');
          const blocked = netStats[o.key] ? `<span class="du-cntb">${netStats[o.key]} bloqueado(s) nesta sessão</span>` : '';
          row.innerHTML = `<span class="tgi">${icon(o.icon, 18)}</span><div class="tgt"><b>${esc(o.label)}</b><small>${esc(o.desc)}</small>${blocked}</div><div class="du-sw"></div>`;

          row.addEventListener('click', () => { const next = !row.classList.contains('on'); if (!applyOpt(o, next)) return; setOptEnabled(o.key, next); row.classList.toggle('on', next); toast(next ? 'Ativado.' : 'Desativado.', next ? 'ok' : 'inf', o.label); });
          body.appendChild(row);
        }
      }
      body.appendChild(el('div', { className: 'du-sec' }, 'Ações rápidas'));
      const cb = el('button', { className: 'du-btn' }); cb.innerHTML = `<span style="display:flex">${icon('x', 16)}</span>Fechar todas as DMs`; cb.onclick = closeAllDMs; body.appendChild(cb);
      const mb = el('button', { className: 'du-btn' }); mb.innerHTML = `<span style="display:flex">${icon('bellOff', 16)}</span>Silenciar todos os servidores`; mb.onclick = muteAllServers; body.appendChild(mb);
    }

    function renderDiversos(body) {
      body.innerHTML = '';

      body.appendChild(el('div', { className: 'du-sec' }, 'Ferramentas de desenvolvedor'));
      const dtOpen = el('button', { className: 'du-btn' });
      dtOpen.innerHTML = `<span style="display:flex">${icon('terminal', 16)}</span>Abrir o inspecionar agora`;
      dtOpen.onclick = async () => {
        if (window.__DU_DEVTOOLS_ACTIVE__) { sendNative('devtools'); return; }
        toast('A permissão só é aplicada quando a janela do Discord é criada.', 'inf', 'Reinicie o Discord');
        if (await duConfirm({ title: 'Reiniciar o Discord?', message: 'O inspecionar só pode ser liberado no momento em que a janela é criada.\nReiniciar agora aplica na hora.', confirmLabel: 'Reiniciar agora' })) sendNative('relaunch');
      };
      body.appendChild(dtOpen);

      body.appendChild(el('div', { className: 'du-sec' }, 'Atualizações'));
      body.appendChild(updateSlot());
      const upTg = el('div', { className: 'du-tg' + (updatesOn() ? ' on' : '') }); upTg.setAttribute('role', 'switch');
      upTg.innerHTML = `<span class="tgi">${icon('bell', 18)}</span><div class="tgt"><b>Avisar sobre atualizações</b><small>Versão instalada: ${esc(DU_VERSION)} · confere o GitHub ao abrir e a cada 6&nbsp;h</small></div><div class="du-sw"></div>`;
      upTg.onclick = () => { const on = !upTg.classList.contains('on'); upTg.classList.toggle('on', on); NSET.autoUpdate = true; setNative('updateCheck', on); if (on) sendNative('checkUpdate', { manual: false }); };
      body.appendChild(upTg);
      const upBtn = el('button', { className: 'du-btn', type: 'button' }); upBtn.innerHTML = `<span style="display:flex">${icon('refresh', 16)}</span>Verificar atualizações agora`;
      upBtn.onclick = () => checkUpdatesNow(upBtn);
      body.appendChild(upBtn);

      body.appendChild(el('div', { className: 'du-sec' }, 'Apagar mensagens por ID'));
      const sel = duSelect([{ value: 'channel', label: 'Por ID de Canal' }, { value: 'user', label: 'Por ID de Usuário (abre a DM)' }], 'channel');
      const inp = el('input', { className: 'du-input', type: 'text', placeholder: 'Cole o ID aqui…', spellcheck: false, autocomplete: 'off' });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goBtn.click(); } });
      const goBtn = el('button', { className: 'du-btn red' }); goBtn.innerHTML = `<span style="display:flex">${icon('trash', 16)}</span>Apagar minhas mensagens`;
      body.appendChild(sel.el); body.appendChild(inp); body.appendChild(goBtn);
      goBtn.onclick = async () => {
        const idv = inp.value.trim(); if (!/^\d{15,21}$/.test(idv)) { toast('ID inválido (só números).', 'err'); return; }
        if (!(await duConfirm({ title: 'Apagar mensagens', message: 'Apagar TODAS as suas mensagens nesse alvo? Irreversível.', danger: true, confirmLabel: 'Apagar', requireCheck: 'Entendo que não dá pra desfazer' }))) return;
        const isUser = sel.value === 'user';
        runJob(isUser ? `Limpando DM · ${idv}` : `Limpando canal · ${idv}`, 'trash', 'Procurando mensagens…', async (job) => {
          let cid = idv;
          if (isUser) { const open = await req('/users/@me/channels', { method: 'POST', json: { recipients: [idv] } }); if (!open.ok) throw new Error('não foi possível abrir a DM'); cid = open.data.id; }
          const res = await deleteMyMessagesInChannel(cid, job);
          toast(deleteSummary(res), job.cancelled ? 'inf' : 'ok', job.cancelled ? 'Cancelado' : 'Mensagens apagadas');
        });
      };

      body.appendChild(el('div', { className: 'du-sec' }, 'Ações em massa (irreversível)'));
      body.appendChild(el('div', { className: 'du-hint' }, 'Cada ação pede confirmação e roda em segundo plano — dá pra fechar o menu.'));
      const massBtn = (label, iconName, handler) => { const b = el('button', { className: 'du-btn red' }); b.innerHTML = `<span style="display:flex">${icon(iconName, 16)}</span>${label}`; b.onclick = handler; body.appendChild(b); };

      massBtn('Apagar minhas mensagens em TODAS as DMs', 'chat', async () => {
        const dms = await loadDMs();
        if (!dms.length) { toast('Você não tem nenhuma DM aberta.', 'inf'); return; }
        const groups = dms.filter((c) => c.type === 3).length;
        if (!(await duConfirm({ title: 'Apagar em todas as DMs', message: `Apaga TODAS as suas mensagens em ${dms.length} conversa(s)` + (groups ? ` (${groups} grupo(s))` : '') + '.\nSó entram as DMs que aparecem na sua lista — DMs fechadas ficam de fora.\nAs mensagens das outras pessoas não são mexidas. Irreversível.', danger: true, confirmLabel: 'Apagar tudo', requireCheck: 'Entendo que não dá pra desfazer' }))) return;
        runJob('Limpando todas as DMs', 'chat', 'Contando mensagens…', async (job) => {
          const res = await deleteMyMessagesInDMs(dms, job);
          const tail = res.failed ? ` ${res.failed} DM(s) não puderam ser lidas.` : '';
          toast(deleteSummary(res, `em ${res.dms} DM(s)`) + tail, job.cancelled ? 'inf' : (res.failed ? 'warn' : 'ok'), job.cancelled ? 'Cancelado' : 'DMs limpas');
        });
      });

      massBtn('Remover TODOS os amigos', 'userMinus', async () => {
        if (!(await duConfirm({ title: 'Remover todos os amigos', message: 'Remove TODOS os seus amigos. Irreversível.', danger: true, confirmLabel: 'Remover todos', requireCheck: 'Entendo que não dá pra desfazer' }))) return;
        const fr = await loadFriends();
        if (!fr.length) { toast('Você não tem amigos na lista.', 'inf'); return; }
        runJob('Removendo amigos', 'userMinus', `${fr.length} amigo(s)`, async (job) => {
          let done = 0;
          await pool(fr, 4, async (f) => {
            const r = await reqRL(`/users/@me/relationships/${f.user.id}`, { method: 'DELETE' }, job);
            if (r.ok || r.status === 204) done++;
            job.update(done, fr.length, `${done} de ${fr.length} removido(s)…`);
          }, job);
          if (!job.cancelled) cache.set('friends', []);
          toast(`${done} de ${fr.length} amigo(s) removido(s).`, job.cancelled ? 'inf' : 'ok', job.cancelled ? 'Cancelado' : 'Amigos removidos');
        });
      });
      massBtn('Sair de TODOS os servidores', 'door', async () => {
        if (!(await duConfirm({ title: 'Sair de todos os servidores', message: 'Sai de TODOS os servidores (menos os que você é dono). Irreversível.', danger: true, confirmLabel: 'Sair de todos', requireCheck: 'Entendo que não dá pra desfazer' }))) return;
        const gs = (await loadGuilds()).filter((g) => !g.owner);
        if (!gs.length) { toast('Nenhum servidor para sair.', 'inf'); return; }
        runJob('Saindo dos servidores', 'door', `${gs.length} servidor(es)`, async (job) => {
          let done = 0;
          await pool(gs, 4, async (g) => {
            const r = await reqRL(`/users/@me/guilds/${g.id}`, { method: 'DELETE' }, job);
            if (r.ok || r.status === 204) done++;
            job.update(done, gs.length, `${done} de ${gs.length} servidor(es)…`);
          }, job);
          toast(`Saiu de ${done} de ${gs.length} servidor(es).`, job.cancelled ? 'inf' : 'ok', job.cancelled ? 'Cancelado' : 'Servidores');
        });
      });
    }

    const Q_PRIORITY = ['WATCH_VIDEO', 'WATCH_VIDEO_ON_MOBILE', 'PLAY_ON_DESKTOP', 'STREAM_ON_DESKTOP', 'PLAY_ON_XBOX', 'PLAY_ON_PLAYSTATION', 'PLAY_ACTIVITY'];
    const Q_TEXT = { WATCH_VIDEO: 'Assistir vídeo', WATCH_VIDEO_ON_MOBILE: 'Assistir vídeo (mobile)', PLAY_ON_DESKTOP: 'Jogar no PC', STREAM_ON_DESKTOP: 'Transmitir no PC', PLAY_ON_XBOX: 'Jogar no Xbox', PLAY_ON_PLAYSTATION: 'Jogar no PlayStation', PLAY_ACTIVITY: 'Atividade' };

    async function qapi(path, method = 'GET', body, headers) {
      const rest = headers ? null : findRestAPI();
      if (rest) {
        const opts = { url: path }; if (body !== undefined) opts.body = body;
        const fn = method === 'POST' ? rest.post : method === 'PATCH' ? rest.patch : method === 'DELETE' ? (rest.del || rest.delete) : rest.get;
        try { const res = await fn.call(rest, opts); return { ok: true, status: res.status ?? 200, data: res.body !== undefined ? res.body : res }; }
        catch (e) { return { ok: false, status: e.status ?? e.statusCode ?? 500, data: e.body ?? null }; }
      }
      return req(path, { method, json: body, headers });
    }

    async function qapiRL(path, method, body, headers, ctx) {
      for (let attempt = 0; attempt < 12; attempt++) {
        if (ctx && ctx.cancelled) return { ok: false, status: 0, data: null, cancelled: true };
        const wait = GLOBAL_RL.until - Date.now();
        if (wait > 0) await slCancel(Math.min(wait, 30000), ctx);
        const r = await qapi(path, method, body, headers);
        if (r.status !== 429) return r;
        const d = r.data || {};
        let ra = Number(d.retry_after);
        if (!isFinite(ra) || ra < 0) ra = 1;
        const ms = Math.min(60000, Math.round(ra > 1000 ? ra : ra * 1000) + 400);
        if (d.global) GLOBAL_RL.until = Date.now() + ms;
        if (ctx && ctx.onRate) ctx.onRate(Math.ceil(ms / 1000));
        await slCancel(ms, ctx);
      }
      return { ok: false, status: 429, data: null };
    }
    async function loadQuests() { const r = await qapi('/quests/@me'); return r.ok && r.data && Array.isArray(r.data.quests) ? r.data.quests : []; }
    function qTasks(q) { return (q.config && q.config.task_config_v2 && q.config.task_config_v2.tasks) || {}; }
    function qPick(q) {
      const t = qTasks(q);
      const mk = (k) => { const task = t[k] || {}; const app = (Array.isArray(task.applications) && task.applications[0] && task.applications[0].id) || (q.config && q.config.application && q.config.application.id) || null; return { type: k, target: task.target || task.target_seconds || 0, appId: app }; };
      for (const k of Q_PRIORITY) if (t[k]) return mk(k);
      const k = Object.keys(t)[0]; return k ? mk(k) : null;
    }
    const qProgress = (us, type) => { const p = us && us.progress && us.progress[type]; return p && typeof p.value === 'number' ? p.value : 0; };
    const qUserStatus = (d) => (d && (d.quest_user_status || d.user_status || d)) || {};
    function qReward(q) { const r = q.config && q.config.rewards_config && q.config.rewards_config.rewards && q.config.rewards_config.rewards[0]; if (!r) return 'Recompensa'; if (r.type === 4) return `${r.orb_quantity} Orbs`; return (r.messages && r.messages.name) || 'Recompensa'; }
    // docs.discord.food › Quest Reward Type
    const Q_REWARD_TYPES = [[4, 'Orbs'], [3, 'Decorações'], [2, 'Itens de jogo'], [1, 'Códigos'], [5, 'Nitro']];
    const Q_REWARD_KNOWN = new Set(Q_REWARD_TYPES.map((x) => x[0]));
    const qRewardTypes = (q) => ((q.config && q.config.rewards_config && q.config.rewards_config.rewards) || []).map((r) => Number(r && r.type)).filter(Boolean);
    const rewardFilter = () => (Array.isArray(NSET.questRewards) ? NSET.questRewards.map(Number) : null); // null = todas
    function rewardWanted(q) {
      const f = rewardFilter(); if (!f) return true;
      const ts = qRewardTypes(q).filter((t) => Q_REWARD_KNOWN.has(t));
      return ts.length ? ts.some((t) => f.includes(t)) : false;
    }
    function qDur(sec) { if (sec >= 60) { const m = Math.floor(sec / 60), s = sec % 60; return s ? `${m}min ${s}s` : `${m}min`; } return `${sec}s`; }
    function qAsset(q) { const a = (q.config && q.config.assets) || {}; const p = a.game_tile_dark || a.game_tile || a.hero; return p ? (p.startsWith('http') ? p : `${CDN}/${p}`) : ''; }
    function qStatus(q) { const now = Date.now(); const exp = q.config && q.config.expires_at ? new Date(q.config.expires_at).getTime() : 0; const us = q.user_status || {}; if (us.completed_at) return 'done'; if (exp && exp < now) return 'expired'; if (us.enrolled_at) return 'pending'; return 'available'; }

    async function completeQuest(q, onProgress) {
      const pick = qPick(q); if (!pick) throw new Error('missão sem tarefa suportada');
      const { type, target, appId } = pick; const id = q.id;
      let us = q.user_status || {};
      if (!us.enrolled_at) {
        // docs: enroll aceita location, metadata_sealed e traffic_metadata_sealed.
        const body = { location: 11, metadata_sealed: null };
        if (q.traffic_metadata_sealed) body.traffic_metadata_sealed = q.traffic_metadata_sealed;
        const en = await qapi(`/quests/${id}/enroll`, 'POST', body);
        if (!(en.ok || en.status === 200 || en.status === 204)) throw new Error('falha ao inscrever (' + en.status + ')');
        us = { ...us, ...qUserStatus(en.data) };
        if (!us.enrolled_at) us.enrolled_at = new Date().toISOString();
      }
      if (us.completed_at) return true;
      let cur = Math.min(target, qProgress(us, type)), fails = 0;
      if (cur) onProgress(cur, target);
      const failed = (res) => { if (++fails >= 10) throw new Error(`o Discord recusou o progresso da missão (${res.status})`); };
      if (type.startsWith('WATCH_')) {
        // O servidor só aceita timestamp até ~10s além do tempo real desde a inscrição.
        const enrolledAt = Date.parse(us.enrolled_at) || Date.now();
        while (cur < target && !questCancel) {
          const allowed = Math.floor((Date.now() - enrolledAt) / 1000) + 10;
          const next = Math.min(target, cur + 7);
          if (next > allowed) { await sl(1000); continue; }
          const res = await qapi(`/quests/${id}/video-progress`, 'POST', { timestamp: next });
          if (res.status === 429) { await sl(8000); continue; }
          if (res.status === 400) { failed(res); await sl(5000); continue; }
          if (res.ok || res.status === 200) {
            fails = 0;
            const st = qUserStatus(res.data);
            cur = next; onProgress(cur, target);
            if (st.completed_at) { cur = target; break; }
          } else { failed(res); await sl(5000); continue; }
          await sl(1000);
        }
      } else {
        // docs: application_id identifica o jogo; stream_key só é exigido em missões de transmissão.
        const hb = (terminal) => { const b = { terminal }; if (appId) b.application_id = appId; if (type === 'STREAM_ON_DESKTOP' || type === 'PLAY_ACTIVITY') b.stream_key = `call:${id}:1`; return qapi(`/quests/${id}/heartbeat`, 'POST', b); };
        let stuck = 0;
        while (cur < target && !questCancel) {
          const res = await hb(false);
          if (res.status === 429) { await sl(8000); continue; }
          if (!(res.ok || res.status === 200)) { failed(res); await sl(10000); continue; }
          fails = 0;
          const st = qUserStatus(res.data);
          if (st.completed_at) { cur = target; break; }
          const np = qProgress(st, type);
          if (np > cur) { cur = Math.min(np, target); stuck = 0; onProgress(cur, target); if (cur >= target) { await hb(true); break; } }
          else if (++stuck >= 8) {
            await hb(true);
            throw new Error('o progresso parou de subir — o Discord não está contando esta missão neste PC');
          }
          await sl(24000);
        }
      }
      return cur >= target;
    }

    let activeQuest = null, questCancel = false, questQueueRunning = false, lastCancelled = false, questProgressEl = null;

    let questFilter = 'available';
    const questName = (q) => (q.config && q.config.messages && q.config.messages.quest_name) || 'Missão';

    function qSortKey(q) { const pick = qPick(q); const vid = pick && pick.type.startsWith('WATCH_') ? 0 : 1; const r = q.config && q.config.rewards_config && q.config.rewards_config.rewards && q.config.rewards_config.rewards[0]; const orbs = r && r.type === 4 ? 0 : 1; return vid * 2 + orbs; }
    function updateQuestProgress(cur, tot) {
      if (activeQuest) { activeQuest.current = cur; activeQuest.target = tot; if (activeQuest.job) activeQuest.job.update(cur, tot, `${cur} / ${tot}s`); }
      if (questProgressEl) { const pct = tot > 0 ? Math.min(100, Math.round(cur / tot * 100)) : 0; questProgressEl.bar.style.width = pct + '%'; const eta = activeQuest && activeQuest.job ? jobEta(activeQuest.job) : ''; questProgressEl.text.textContent = `${cur} / ${tot}s` + (eta ? ` · ${eta}` : ''); }
    }
    const isMissoesActive = () => panel && panel.classList.contains('open') && tabs[activeTab] && tabs[activeTab].name === 'Missões';
    function refreshMissoes() { if (isMissoesActive()) renderMissoes(panelBody); }

    const CLAIM_SKIP_CODES = new Set([10008]);
    const questBroken = new Set();

    async function claimQuest(q, headers, ctx) {
      // docs: claim-reward aceita platform, location, metadata_sealed e traffic_metadata_sealed.
      const body = { platform: 0, location: 11, metadata_sealed: null };
      if (q.traffic_metadata_sealed) body.traffic_metadata_sealed = q.traffic_metadata_sealed;
      const r = await qapiRL(`/quests/${q.id}/claim-reward`, 'POST', body, headers, ctx);
      if (r.cancelled) return { ok: false, cancelled: true };
      if (r.ok || r.status === 200) {
        // A resposta pode ser 200 com "errors" e sem claimed_at — nesse caso nada foi coletado.
        const d = r.data || {};
        const errs = Array.isArray(d.errors) ? d.errors : [];
        if (errs.length && !d.claimed_at) return { ok: false, error: (errs[0] && errs[0].message) || 'o Discord recusou a coleta' };
        return { ok: true };
      }
      const cap = captchaFrom(r.data);
      if (cap) { log('claim-reward pediu captcha', r.status, r.data); return { ok: false, captcha: cap }; }
      const code = r.data && r.data.code;
      if (CLAIM_SKIP_CODES.has(code) || r.status === 404) {
        questBroken.add(q.id);
        log('claim-reward com erro permanente, ignorando missão', q.id, r.status, r.data);
        return { ok: false, skip: true, error: (r.data && r.data.message) || `Erro ${r.status}` };
      }
      return { ok: false, error: (r.data && r.data.message) || `Erro ${r.status}` };
    }

    async function claimQuestInteractive(q, note, opts) {
      const ctx = opts || {};
      try {
        let res = await claimQuest(q, undefined, ctx);
        if (res.cancelled) return { ok: false, cancelled: true };
        for (let i = 0; i < 3 && res.captcha; i++) {
          const cap = res.captcha;
          const token = await duCaptcha(cap, note, ctx.auto);
          if (!token) return { ok: false, cancelled: true };
          res = await claimQuest(q, captchaHeaders(cap, token), ctx);
          if (res.cancelled) return { ok: false, cancelled: true };
        }
        if (res.ok) return { ok: true };
        if (res.skip) return { ok: false, skip: true, error: res.error };
        if (res.captcha) return { ok: false, error: 'O Discord recusou o hCaptcha 3 vezes. Tente de novo daqui a pouco, ou colete pela aba Missões do próprio Discord.' };
        return { ok: false, error: res.error || 'Falha ao coletar' };
      } catch (e) { return { ok: false, error: e && e.message ? e.message : 'Falha ao coletar' }; }
    }
    async function runQuestBackground(q) {
      activeQuest = { id: q.id, name: questName(q), current: 0, target: (qPick(q) || {}).target || 0, running: true, job: null };
      questCancel = false; lastCancelled = false;

      const job = startJob('Missão: ' + activeQuest.name, 'compass', 'Inscrevendo…');
      job.onCancel = () => { questCancel = true; };
      activeQuest.job = job;
      refreshMissoes();
      let ok = false;
      let needsCaptcha = false, claimError = null;
      try {
        ok = await completeQuest(q, (c, t) => updateQuestProgress(c, t));
        if (ok) {
          job.note('Coletando recompensa…');

          let cl = null;
          try { cl = await claimQuest(q); } catch (e) { cl = { ok: false, error: e && e.message }; }
          needsCaptcha = !!(cl && cl.captcha);
          if (!needsCaptcha && !(cl && cl.ok)) claimError = (cl && cl.error) || 'falha ao coletar';
        }
      }
      catch (e) { toast(e.message, 'err', 'Erro na missão'); }
      if (!ok && !questCancel) questFails.set(q.id, (questFails.get(q.id) || 0) + 1);
      job.end();
      activeQuest.running = false; activeQuest.job = null; lastCancelled = questCancel && !ok;
      if (ok && needsCaptcha) toast(`${activeQuest.name} — o Discord pediu um hCaptcha. Abra Missões › Recompensas e clique em Coletar.`, 'warn', 'Recompensa esperando você');
      else if (ok && claimError) toast(`${activeQuest.name} — missão concluída, mas a recompensa não foi coletada (${claimError}). Tente em Missões › Recompensas.`, 'warn', 'Recompensa pendente');
      else if (ok) toast(`${activeQuest.name} — recompensa coletada.`, 'ok', 'Missão concluída');
      else if (lastCancelled) toast(activeQuest.name, 'inf', 'Missão cancelada');
      return ok;
    }
    async function doQuest(q) { if (activeQuest && activeQuest.running) { toast('Já há uma missão em andamento', 'inf'); return; } await runQuestBackground(q); refreshMissoes(); }
    // Missões que falharam 2x nesta sessão saem da fila automática (evita repetir a cada verificação).
    const questFails = new Map();
    const questDoable = (q) => { const s = qStatus(q); return (s === 'available' || s === 'pending') && rewardWanted(q); };
    async function doAllQuests(silentStart, auto) {
      if (questQueueRunning || (activeQuest && activeQuest.running)) { if (!auto) toast('Já há missões em andamento', 'inf'); return; }
      questQueueRunning = true;
      try {
        const list = (await loadQuests()).filter((q) => questDoable(q) && !(auto && (questFails.get(q.id) || 0) >= 2)).sort((a, b) => qSortKey(a) - qSortKey(b));
        if (!list.length) { if (!auto) toast(rewardFilter() ? 'Nenhuma missão disponível com as recompensas escolhidas.' : 'Nenhuma missão disponível', 'inf'); return; }
        if (!silentStart) toast(`Iniciando ${list.length} missão(ões)…`, 'ok');
        for (const q of list) { await runQuestBackground(q); if (lastCancelled) break; }
        if (lastCancelled) toast('Fila de missões interrompida.', 'inf');
        else toast('Fila de missões finalizada ✅', 'ok');
      } finally { questQueueRunning = false; refreshMissoes(); }
    }

    let claimAllRunning = false;
    async function claimAllRewards(list) {
      if (claimAllRunning) { toast('A coleta automática já está rodando.', 'inf'); return; }
      list = (list || []).filter((q) => !questBroken.has(q.id));
      if (!list.length) { toast('Não há recompensas para coletar.', 'inf'); return; }
      claimAllRunning = true;
      refreshMissoes();
      const job = startJob('Coleta automática', 'sparkles', `0 de ${list.length}`);

      const lim = limiter(1500, 900, 20000);
      job.onRate = (secs) => { lim.hit(); job.note(`Limite do Discord — retomando em ${secs}s…`); };
      let done = 0, failed = 0, skipped = 0, stopped = false, lastError = '';
      try {
        for (let i = 0; i < list.length; i++) {
          if (job.cancelled) { stopped = true; break; }
          const q = list[i];
          job.update(done, list.length, `${i + 1}/${list.length} · ${questName(q)}`);
          job.auto = true;
          const res = await claimQuestInteractive(q, `Coletando ${i + 1} de ${list.length}: ${questName(q)}. Resolva o desafio e a fila continua.`, job);
          if (res.ok) { done++; lim.ok(); }
          else if (res.cancelled) { stopped = true; break; }
          else if (res.skip) { skipped++; lim.ok(); }
          else { failed++; lastError = res.error || lastError; }
          job.update(done, list.length, `${done} de ${list.length} coletada(s)`);
          if (i < list.length - 1 && !job.cancelled) {
            job.update(done, list.length, `${done} de ${list.length} · aguardando ${(lim.d / 1000).toFixed(1)}s`);
            await slCancel(lim.d, job);
          }
        }
      } finally { job.end(); claimAllRunning = false; }
      let tail = skipped ? ` · ${skipped} ignorada(s) (com erro no Discord)` : '';
      if (failed) tail += ` · ${failed} falhou(ram)`;
      if (stopped) toast(`${done} de ${list.length} coletada(s) antes de parar.${tail}`, 'inf', 'Coleta interrompida');
      else if (done) toast(`${done} recompensa(s) coletada(s).${tail}`, failed ? 'warn' : 'ok', 'Coleta automática');
      else if (skipped && !failed) toast(`Nenhuma pôde ser coletada: ${skipped} está(ão) com erro no Discord.`, 'inf', 'Coleta automática');
      else toast(lastError || 'Nenhuma recompensa foi coletada.', 'err', 'Coleta automática');
      refreshMissoes();
    }

    function renderQuestProgress(body) {
      body.innerHTML = ''; questProgressEl = null;
      const wrap = el('div', { style: 'padding:28px 8px;text-align:center' });
      wrap.innerHTML = `<div style="font-size:15px;font-weight:800;color:#fff;margin-bottom:4px">Fazendo missão</div>
        <div style="font-size:12px;color:var(--mut);margin-bottom:18px">${esc(activeQuest.name)}</div>
        <div style="width:100%;height:8px;border-radius:5px;background:var(--bg3);overflow:hidden;margin-bottom:12px"><div class="qp-bar" style="height:100%;width:0;background:linear-gradient(90deg,#991b1b,#dc2626);transition:width .2s"></div></div>
        <div class="qp-text" style="font-size:13px;color:#c9c9d1;margin-bottom:18px">…</div>`;
      const cancel = el('button', { className: 'du-btn red', style: 'width:auto;margin:0 auto;padding:9px 26px' }, 'Cancelar');
      cancel.onclick = () => { questCancel = true; };
      wrap.appendChild(cancel);
      body.appendChild(wrap);
      questProgressEl = { bar: wrap.querySelector('.qp-bar'), text: wrap.querySelector('.qp-text') };
      updateQuestProgress(activeQuest.current, activeQuest.target);
    }

    async function renderMissoes(body) {
      if (activeQuest && activeQuest.running) { renderQuestProgress(body); return; }
      questProgressEl = null;
      body.innerHTML = `<div class="du-hint" style="text-align:center;padding:24px 0">Carregando missões…</div>`;
      const quests = await loadQuests();
      if (activeQuest && activeQuest.running) { renderQuestProgress(body); return; }
      body.innerHTML = '';

      const duo = el('div', { className: 'du-duo' });
      const orbRow = statRow('sparkles', 'Orbs', '…');
      duo.appendChild(orbRow.row);
      loadOrbs().then((b) => { orbRow.val.textContent = b == null ? '—' : b.toLocaleString('pt-BR'); });

      const autoRow = el('div', { className: 'du-tg' + (autoQuestsOn() ? ' on' : '') });
      autoRow.setAttribute('role', 'switch');
      autoRow.innerHTML = `<span class="tgi">${icon('rocket', 18)}</span><div class="tgt"><b>Fazer missões automaticamente</b></div><div class="du-sw"></div>`;
      autoRow.addEventListener('click', () => {
        const next = !autoRow.classList.contains('on');
        autoRow.classList.toggle('on', next);
        setAutoQuests(next);
        if (next) { toast('Ao abrir o Discord, a fila começa sozinha.', 'ok', 'Missões automáticas'); questWatchTick(); }
        else toast('Você continua fazendo as missões na mão.', 'inf', 'Missões automáticas');
      });
      duo.appendChild(autoRow);
      body.appendChild(duo);
      body.appendChild(buildQuestSettings(() => renderMissoes(body)));
      body.appendChild(el('div', { className: 'du-sec' }, 'Missões'));

      if (!quests.length) { body.appendChild(el('div', { className: 'du-hint', style: 'text-align:center;padding:24px 0' }, 'Nenhuma missão encontrada.')); return; }

      const claimable = (q) => { const us = q.user_status || {}; return !!us.completed_at && !us.claimed_at; };
      const inFilter = (q, f) => { const s = qStatus(q); if (f === 'available') return questDoable(q); if (f === 'done') return s === 'done'; if (f === 'rewards') return claimable(q); return true; };
      const hiddenByReward = quests.filter((q) => { const s = qStatus(q); return (s === 'available' || s === 'pending') && !rewardWanted(q); }).length;
      const badgeLabel = { available: 'Disponível', pending: 'Pendente', done: 'Concluída', expired: 'Expirada' };
      const filters = [['available', 'Disponíveis'], ['done', 'Concluídas'], ['rewards', 'Recompensas']];
      let active = questFilter;
      const pills = el('div', { className: 'du-pills' });
      const listWrap = el('div');

      const draw = () => {
        listWrap.innerHTML = '';
        if (active === 'available') {
          const n = quests.filter((q) => inFilter(q, 'available')).length;
          if (n) { const allBtn = el('button', { className: 'du-btn acc', style: 'margin:0 0 10px' }); allBtn.innerHTML = `<span style="display:flex">${icon('rocket', 15)}</span>Fazer todas as missões (${n})`; allBtn.onclick = () => doAllQuests(); listWrap.appendChild(allBtn); }
          if (hiddenByReward) listWrap.appendChild(el('div', { className: 'du-hint', style: 'margin:0 0 10px;text-align:center' }, `${hiddenByReward} missão(ões) escondida(s) pelo filtro de recompensa.`));
        } else if (active === 'rewards') {
          const pend = quests.filter((q) => claimable(q) && !questBroken.has(q.id));
          if (pend.length) {
            const allBtn = el('button', { className: 'du-btn acc', style: 'margin:0 0 10px' });
            allBtn.innerHTML = `<span style="display:flex">${icon('sparkles', 15)}</span>${claimAllRunning ? 'Coletando…' : `Coleta automática (${pend.length})`}`;
            allBtn.disabled = claimAllRunning;
            allBtn.onclick = () => claimAllRewards(pend);
            listWrap.appendChild(allBtn);
            listWrap.appendChild(el('div', { className: 'du-hint', style: 'margin:0 0 10px' }, 'Coleta uma atrás da outra. O hCaptcha só aparece quando o Discord pedir.'));
          }
        }
        const items = quests.filter((q) => inFilter(q, active)).sort((a, b) => qSortKey(a) - qSortKey(b));
        if (!items.length) { listWrap.appendChild(el('div', { className: 'du-hint', style: 'text-align:center;padding:16px 0' }, 'Nada aqui.')); return; }
        for (const q of items) {
          const st = qStatus(q), pick = qPick(q), thumb = qAsset(q);
          const broken = active === 'rewards' && questBroken.has(q.id);
          const tagClass = broken ? 'expired' : active === 'rewards' ? 'reward' : st;
          const tagText = broken ? 'Com erro' : active === 'rewards' ? 'Recompensa' : badgeLabel[st];
          const taskLabel = pick ? `${Q_TEXT[pick.type] || pick.type} · ${qDur(pick.target)}` : '—';
          const card = el('div', { className: 'q-card' });
          card.innerHTML = `${thumb ? `<img class="q-thumb" src="${thumb}" data-fb="hide" alt="">` : '<div class="q-thumb"></div>'}
            <div class="q-body">
              <div class="q-top"><div class="q-name">${esc(questName(q))}</div><span class="q-badge ${tagClass}">${tagText}</span></div>
              <div class="q-meta">${esc(taskLabel)}</div>
              <div class="q-reward">${esc(qReward(q))}</div>
            </div>`;
          const bodyEl = card.querySelector('.q-body');
          if (broken) {
            const btn = el('button', { className: 'du-btn q-do' });
            btn.disabled = true;
            btn.innerHTML = `<span style="display:flex">${icon('alert', 14)}</span>Indisponível no Discord`;
            btn.title = 'O Discord responde "Mensagem desconhecida" (10008) para esta recompensa.';
            bodyEl.appendChild(btn);
          } else if (active === 'rewards') {
            const btn = el('button', { className: 'du-btn acc q-do' }); btn.innerHTML = `<span style="display:flex">${icon('check', 14)}</span>Coletar recompensa`;
            btn.onclick = async () => {
              if (claimAllRunning) { toast('Espere a coleta automática terminar.', 'inf'); return; }
              btn.disabled = true;
              const res = await claimQuestInteractive(q);
              if (res.ok) { toast(`${questName(q)} — ${qReward(q)}`, 'ok', 'Recompensa coletada 🎁'); renderMissoes(body); return; }
              if (res.skip) { toast(`${questName(q)} — o Discord responde "${res.error}". Essa recompensa foi ignorada.`, 'inf', 'Recompensa com erro'); renderMissoes(body); return; }
              btn.disabled = false;
              if (res.cancelled) toast('Verificação cancelada — a recompensa continua disponível.', 'inf');
              else toast(res.error, 'err', 'Falha ao coletar');
            };
            bodyEl.appendChild(btn);
          } else if (st === 'available' || st === 'pending') {
            const btn = el('button', { className: 'du-btn acc q-do' }); btn.innerHTML = `<span style="display:flex">${icon('play', 14)}</span>Fazer missão`;
            btn.onclick = () => doQuest(q);
            bodyEl.appendChild(btn);
          }
          listWrap.appendChild(card);
        }
      };
      filters.forEach(([k, label]) => { const n = quests.filter((q) => inFilter(q, k)).length; const p = el('button', { className: 'du-pill' + (k === active ? ' on' : '') }, `${label} (${n})`); p.onclick = () => { active = questFilter = k; pills.querySelectorAll('.du-pill').forEach((x) => x.classList.remove('on')); p.classList.add('on'); draw(); }; pills.appendChild(p); });
      body.appendChild(pills); body.appendChild(listWrap); draw();
    }

    const autoQuestsOn = () => NSET.autoQuests === true;
    const setAutoQuests = (on) => setNative('autoQuests', !!on);
    const QUEST_POLL_OPTS = [15, 30, 60, 120];
    const questPollMin = () => { const m = Number(NSET.questPollMin); return QUEST_POLL_OPTS.includes(m) ? m : 30; };
    const questNotifyOn = () => NSET.questNotify !== false;
    let questWatchTimer = null, questBootTries = 0, questLastCheck = 0, questNextCheck = 0, questChecking = null;

    async function loadOrbs() {
      try {
        const r = await qapi('/users/@me/virtual-currency/balance');
        const b = r && r.data && r.data.balance;
        return typeof b === 'number' ? b : null;
      } catch (_) { return null; }
    }

    // Notificação do sistema só quando o Discord não está em foco (em foco, o aviso do plugin basta).
    function desktopNotify(title, body, onClick) {
      try {
        if (document.hasFocus() || typeof Notification !== 'function' || Notification.permission === 'denied') return;
        const n = new Notification(`Oráculo X · ${title}`, { body });
        n.onclick = () => { try { window.focus(); } catch (_) {} if (onClick) onClick(); };
      } catch (_) {}
    }
    function notifyNewQuests(fresh) {
      const title = fresh.length === 1 ? 'Missão nova' : 'Missões novas';
      const msg = fresh.length === 1 ? `${questName(fresh[0])} · ${qReward(fresh[0])}` : `${fresh.length} missões novas disponíveis.`;
      const open = () => openTab('Missões');
      const t = toast(msg, 'ok', title);
      t.style.cursor = 'pointer';
      t.addEventListener('click', (e) => { if (!e.target.closest('.tx')) open(); });
      desktopNotify(title, msg, open);
    }

    async function questWatchTick(manual) {
      if (questChecking) return questChecking;
      questChecking = (async () => {
        if (!getToken()) { questBootTries++; if (manual) toast('Aguarde o Discord terminar de carregar.', 'inf'); return 'notoken'; }
        questBootTries = 0;
        let quests = [];
        try { quests = await loadQuests(); } catch (_) {}
        questLastCheck = Date.now();
        if (!quests.length) { if (manual) toast('Nenhuma missão encontrada agora.', 'inf', 'Missões verificadas'); refreshMissoes(); return 'empty'; }

        const doable = quests.filter(questDoable);
        const first = !Array.isArray(NSET.questsSeen);
        const seen = first ? [] : NSET.questsSeen;
        const fresh = doable.filter((q) => seen.indexOf(q.id) === -1);
        const ids = quests.map((q) => q.id);
        if (first || ids.length !== seen.length || ids.some((id) => seen.indexOf(id) === -1)) setNative('questsSeen', ids);

        if (!first && fresh.length && questNotifyOn()) notifyNewQuests(fresh);
        else if (manual) toast(doable.length ? `Nenhuma missão nova · ${doable.length} disponível(is).` : 'Nenhuma missão disponível agora.', 'inf', 'Missões verificadas');
        refreshMissoes();

        if (autoQuestsOn() && !questQueueRunning && !(activeQuest && activeQuest.running)) {
          const runnable = doable.filter((q) => (questFails.get(q.id) || 0) < 2);
          if (runnable.length) { toast(`Comecei sozinho: ${runnable.length} missão(ões) na fila.`, 'inf', 'Missões automáticas'); doAllQuests(true, true); }
        }
        return 'ok';
      })().finally(() => { questChecking = null; });
      return questChecking;
    }

    function scheduleQuestWatch(ms) {
      clearTimeout(questWatchTimer);
      questNextCheck = Date.now() + ms;
      questWatchTimer = setTimeout(async () => {
        let r; try { r = await questWatchTick(); } catch (_) {}
        scheduleQuestWatch(r === 'notoken' && questBootTries < 20 ? 30000 : questPollMin() * 60000);
      }, ms);
    }
    function startQuestWatch() { if (!questWatchTimer) scheduleQuestWatch(25000); }

    const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'agora há pouco' : `há ${fmtDur(s * 1000)}`; };
    const QSET_KEY = 'DiscordUtils.qsetOpen';
    function buildQuestSettings(rerender) {
      let open = false; try { open = localStorage.getItem(QSET_KEY) === '1'; } catch (_) {}
      const box = el('div', { className: 'du-qset' + (open ? ' open' : '') });
      const head = el('button', { className: 'du-qset-h', type: 'button' });
      head.setAttribute('aria-expanded', String(open));
      head.innerHTML = `<span class="i">${icon('clock', 15)}</span><span class="t">Verificação e filtros</span><span class="s"></span><span class="chev">${icon('chevron', 15)}</span>`;
      const summary = head.querySelector('.s');
      const paintSummary = () => {
        const f = rewardFilter();
        const names = f ? Q_REWARD_TYPES.filter(([t]) => f.includes(t)).map((x) => x[1]).join(', ') : 'todas as recompensas';
        summary.textContent = `a cada ${fmtDur(questPollMin() * 60000)} · ${names}`;
      };
      head.onclick = () => { const on = !box.classList.contains('open'); box.classList.toggle('open', on); head.setAttribute('aria-expanded', String(on)); try { localStorage.setItem(QSET_KEY, on ? '1' : '0'); } catch (_) {} };
      const inner = el('div', { className: 'du-qset-b' });

      const row = el('div', { className: 'du-qrow' });
      row.appendChild(el('span', { className: 'lbl' }, 'Verificar a cada'));
      const sel = duSelect(QUEST_POLL_OPTS.map((m) => ({ value: String(m), label: fmtDur(m * 60000) })), String(questPollMin()));
      const status = el('div', { className: 'du-hint', style: 'margin-top:7px' });
      const paintStatus = () => { status.textContent = (questLastCheck ? `Última verificação ${ago(questLastCheck)}` : 'Ainda não verificou nesta sessão') + (questNextCheck > Date.now() ? ` · próxima em ${fmtDur(questNextCheck - Date.now())}` : ''); };
      sel.onchange = (v) => {
        setNative('questPollMin', Number(v));
        const ms = questPollMin() * 60000;
        scheduleQuestWatch(questLastCheck ? Math.max(5000, questLastCheck + ms - Date.now()) : ms);
        paintStatus(); paintSummary();
      };
      const now = el('button', { className: 'du-btn', type: 'button' }); now.innerHTML = `<span style="display:flex">${icon('refresh', 14)}</span>Verificar agora`;
      now.onclick = async () => { now.disabled = true; try { await questWatchTick(true); } finally { now.disabled = false; scheduleQuestWatch(questPollMin() * 60000); paintStatus(); } };
      row.appendChild(sel.el); row.appendChild(now);
      inner.appendChild(row); inner.appendChild(status);

      const nt = el('div', { className: 'du-tg' + (questNotifyOn() ? ' on' : '') }); nt.setAttribute('role', 'switch');
      nt.innerHTML = `<span class="tgi">${icon('bell', 17)}</span><div class="tgt"><b>Avisar quando aparecer missão nova</b><small>Com o Discord minimizado, também mostra uma notificação do Windows</small></div><div class="du-sw"></div>`;
      nt.onclick = () => { const on = !nt.classList.contains('on'); nt.classList.toggle('on', on); setNative('questNotify', on); };
      inner.appendChild(nt);

      inner.appendChild(el('div', { className: 'du-sec' }, 'Recompensas que me interessam'));
      const chips = el('div', { className: 'du-pills' });
      for (const [type, label] of Q_REWARD_TYPES) {
        const f = rewardFilter();
        const c = el('button', { className: 'du-pill' + (!f || f.includes(type) ? ' on' : ''), type: 'button' }, label);
        c.setAttribute('aria-pressed', String(!f || f.includes(type)));
        c.onclick = () => {
          const cur = rewardFilter() || Q_REWARD_TYPES.map((x) => x[0]);
          const next = cur.includes(type) ? cur.filter((t) => t !== type) : cur.concat(type);
          if (!next.length) { toast('Deixe pelo menos um tipo de recompensa marcado.', 'inf'); return; }
          setNative('questRewards', next.length === Q_REWARD_TYPES.length ? null : next);
          rerender();
        };
        chips.appendChild(c);
      }
      inner.appendChild(chips);
      inner.appendChild(el('div', { className: 'du-hint' }, 'Vale para a lista, para "Fazer todas" e para o modo automático.'));

      box.appendChild(head); box.appendChild(inner);
      paintSummary(); paintStatus();
      const tick = setInterval(() => { if (!box.isConnected) { clearInterval(tick); return; } paintStatus(); }, 15000);
      return box;
    }

    const captchaFrom = (d) => (d && d.captcha_sitekey ? {
      sitekey: d.captcha_sitekey,
      rqdata: d.captcha_rqdata || null,
      rqtoken: d.captcha_rqtoken || null,
      sessionId: d.captcha_session_id || null,
      service: d.captcha_service || 'hcaptcha',
    } : null);
    const captchaHeaders = (cap, token) => {
      const h = { 'x-captcha-key': token };
      if (cap.rqtoken) h['x-captcha-rqtoken'] = cap.rqtoken;
      if (cap.sessionId) h['x-captcha-session-id'] = cap.sessionId;
      return h;
    };

    let hcapLoad = null;
    function loadHCaptcha() {
      if (window.hcaptcha && window.hcaptcha.render) return Promise.resolve(window.hcaptcha);
      if (hcapLoad) return hcapLoad;
      hcapLoad = new Promise((resolve, reject) => {
        const cb = '__duHCaptchaReady';
        const ready = () => window.hcaptcha && typeof window.hcaptcha.render === 'function';
        const fail = (msg) => { hcapLoad = null; reject(new Error(msg)); };
        window[cb] = () => { if (ready()) resolve(window.hcaptcha); else fail('o hCaptcha carregou vazio'); };
        const s = document.createElement('script');
        s.src = `https://js.hcaptcha.com/1/api.js?render=explicit&onload=${cb}`;
        s.async = true; s.defer = true;
        s.onerror = () => fail('não foi possível baixar o hCaptcha');
        document.head.appendChild(s);

        setTimeout(() => { if (ready()) resolve(window.hcaptcha); else fail('tempo esgotado ao carregar o hCaptcha'); }, 20000);
      });
      return hcapLoad;
    }

    function duCaptcha(cap, message, auto) {
      return new Promise((resolve) => {
        const bg = el('div', { id: 'du-modalbg', className: 'cap' });
        bg.innerHTML = `<div id="du-modal" class="cap">
          <div class="mi">${icon('shield', 22)}</div>
          <div class="mt">Verificação do Discord</div>
          <div class="mm">${esc(message || 'O Discord pediu um hCaptcha para liberar esta ação. Resolva aqui e a coleta continua sozinha.')}</div>
          <div class="cap-box"><div class="cap-msg">Carregando o hCaptcha…</div></div>
          <div class="macts"><button class="du-btn cancel">Cancelar</button></div>
        </div>`;
        document.body.appendChild(bg);
        document.documentElement.classList.add('du-captcha-open');
        requestAnimationFrame(() => bg.classList.add('on'));

        const box = bg.querySelector('.cap-box');
        let widgetId = null, settled = false;
        const done = (v) => {
          if (settled) return;
          settled = true;
          document.removeEventListener('keydown', onCapKey, true);
          try { if (widgetId !== null && window.hcaptcha) window.hcaptcha.remove(widgetId); } catch (_) {}
          document.documentElement.classList.remove('du-captcha-open');
          bg.classList.remove('on');
          setTimeout(() => bg.remove(), 130);
          resolve(v);
        };
        const fatal = (msg) => { if (!settled) box.innerHTML = `<div class="cap-msg err">${esc(msg)}</div>`; };
        bg.querySelector('.cancel').onclick = () => done(null);
        const onCapKey = (e) => { if (e.key === 'Escape' && !settled) { e.preventDefault(); e.stopPropagation(); done(null); } };
        document.addEventListener('keydown', onCapKey, true);

        if (cap.service && cap.service !== 'hcaptcha') { fatal(`Captcha "${cap.service}" não é suportado pelo plugin.`); return; }

        loadHCaptcha().then((hc) => {
          if (settled) return;
          box.innerHTML = '';

          const host = el('div', { className: 'cap-host' });
          const msg = el('div', { className: 'cap-msg' }, auto ? 'Abrindo o desafio…' : 'Clique abaixo para abrir o desafio.');
          const go = el('button', { className: 'du-btn acc cap-go' }, 'Resolver desafio');
          box.appendChild(host); box.appendChild(msg); box.appendChild(go);

          const say = (text, isErr) => { msg.className = 'cap-msg' + (isErr ? ' err' : ''); msg.textContent = text; };
          const again = (text) => { if (settled) return; say(text, true); go.textContent = 'Tentar de novo'; go.disabled = false; };

          const conf = {
            sitekey: cap.sitekey,
            theme: 'dark',
            size: 'invisible',

            callback: (t) => done(t),
            'error-callback': () => again('O hCaptcha falhou.'),
            'expired-callback': () => again('O desafio expirou.'),
            'chalexpired-callback': () => again('O desafio expirou.'),
            'close-callback': () => again('Você fechou o desafio.'),
          };
          try { widgetId = hc.render(host, conf); }
          catch (e) { fatal('Não deu pra montar o hCaptcha: ' + e.message); return; }

          const bindRq = () => { if (!cap.rqdata || !hc.setData) return; try { hc.setData(widgetId, { rqdata: cap.rqdata }); } catch (_) {} };
          bindRq();

          const run = () => {
            if (settled) return;
            go.disabled = true;
            say('Resolva o desafio na janela do hCaptcha.');
            bindRq();
            let p;
            try { p = hc.execute(widgetId, cap.rqdata ? { rqdata: cap.rqdata, async: true } : { async: true }); }
            catch (e) { again('Não deu pra abrir o desafio: ' + e.message); return; }
            if (p && typeof p.then === 'function') {
              p.then((r) => { const t = typeof r === 'string' ? r : (r && r.response); if (t) done(t); else again('O desafio foi fechado.'); })
               .catch(() => again('O desafio foi fechado ou falhou.'));
            }
          };
          go.onclick = run;

          if (auto) run();
        }).catch((e) => fatal(e.message + ' — dá pra coletar essa recompensa pela aba Missões do próprio Discord.'));
      });
    }

    let panel, panelBody, tabButtons = [], activeTab = 0, positioned = false;
    const tabs = [
      { name: 'Painel', icon: 'user', render: renderPainel },
      { name: 'Missões', icon: 'compass', render: renderMissoes },
      { name: 'Amigos', icon: 'users', render: renderAmigos },
      { name: 'Servidores', icon: 'grid', render: renderServidores },
      { name: 'Otimizações', icon: 'rocket', render: renderOtimizacoes },
      { name: 'Diversos', icon: 'trash', render: renderDiversos },
    ];

    function openTab(name) {
      const i = tabs.findIndex((t) => t.name === name);
      if (i < 0 || !panel) return;
      activeTab = i;
      tabButtons.forEach((b, k) => b.classList.toggle('active', k === i));
      togglePanel(true);
    }

    // ---- Aviso de atualização (o inject.js consulta o GitHub e só troca os arquivos quando você mandar) ----
    let duUpdate = window.__DU_UPDATE__ && window.__DU_UPDATE__.status === 'available' ? window.__DU_UPDATE__ : null;
    let updateToasted = null, updateWaiting = null;
    const updatesOn = () => NSET.updateCheck !== false && NSET.autoUpdate !== false;
    function paintUpdateSlot(slot) {
      slot.innerHTML = '';
      if (!duUpdate) return;
      const u = duUpdate;
      const card = el('div', { className: 'du-upd' });
      const extra = [u.notes ? String(u.notes).trim() : '', u.devSource ? 'Instalado a partir de uma pasta local: só a cópia instalada é trocada — a pasta do projeto não muda.' : ''].filter(Boolean).join('\n\n');
      card.innerHTML = `<span class="ui">${icon('rocket', 18)}</span><div class="ub"><div class="ut">Nova versão ${esc(u.version)} disponível</div><div class="um">Você tem a ${esc(u.current || DU_VERSION)}.${extra ? '\n\n' + esc(extra) : ''}</div></div>`;
      const btn = el('button', { className: 'du-btn acc', type: 'button' }); btn.innerHTML = `<span style="display:flex">${icon('refresh', 14)}</span>Atualizar agora`;
      btn.onclick = async () => {
        if (!(await duConfirm({ title: 'Atualizar o Oráculo X', message: `Baixar e instalar a versão ${u.version}?\nOs arquivos atuais ficam guardados como .bak.`, confirmLabel: 'Atualizar' }))) return;
        btn.disabled = true; btn.textContent = 'Atualizando…';
        sendNative('applyUpdate', { version: u.version });
      };
      card.querySelector('.ub').appendChild(btn);
      slot.appendChild(card);
    }
    const repaintUpdateSlots = () => document.querySelectorAll('#du-panel .du-upd-slot').forEach(paintUpdateSlot);
    const updateSlot = () => { const s = el('div', { className: 'du-upd-slot' }); paintUpdateSlot(s); return s; };
    function onUpdateInfo(info, manual) {
      if (updateWaiting) { clearTimeout(updateWaiting.timer); updateWaiting.done(); updateWaiting = null; }
      if (info.status === 'available') {
        duUpdate = info;
        if (updateToasted !== info.version) {
          updateToasted = info.version;
        const t = toast(`Versão ${info.version} disponível (você tem a ${info.current || DU_VERSION}). Clique para ver.`, 'inf', 'Atualização do Oráculo X');
          t.style.cursor = 'pointer';
          t.addEventListener('click', (e) => { if (!e.target.closest('.tx')) openTab('Painel'); });
        }
      } else {
        if (info.status !== 'error') duUpdate = null;
        if (manual) toast(info.status === 'error' ? `Não deu pra verificar: ${info.error || 'erro desconhecido'}` : `Você já está na versão mais recente (${info.current || DU_VERSION}).`, info.status === 'error' ? 'err' : 'ok', 'Atualizações');
      }
      repaintUpdateSlots();
    }
    async function onUpdateApplied(d) {
      if (!d.ok) { toast(d.error || 'Falha ao atualizar.', 'err', 'Atualização'); repaintUpdateSlots(); return; }
      duUpdate = null; repaintUpdateSlots();
      if (await duConfirm({ title: 'Atualizado', message: `Versão ${d.version} instalada.\nReinicie o Discord para carregar a versão nova.`, confirmLabel: 'Reiniciar agora', cancelLabel: 'Depois' })) sendNative('relaunch');
    }
    window.addEventListener('du-native', (e) => {
      const d = (e && e.detail) || {};
      if (d.type === 'update') onUpdateInfo(d.info || {}, !!d.manual);
      else if (d.type === 'updateApplied') onUpdateApplied(d);
    });
    function checkUpdatesNow(btn) {
      if (updateWaiting) return;
      if (btn) btn.disabled = true;
      updateWaiting = { done: () => { if (btn) btn.disabled = false; }, timer: setTimeout(() => { if (updateWaiting) { updateWaiting.done(); updateWaiting = null; } toast('O Oráculo X não respondeu — reinicie o Discord e tente de novo.', 'err', 'Atualizações'); }, 45000) };
      sendNative('checkUpdate', { manual: true });
    }

    const renderActiveTab = () => {
      const fresh = el('div', { className: 'du-body' });
      panelBody.replaceWith(fresh); panelBody = fresh;
      try { const r = tabs[activeTab].render(panelBody); if (r && r.catch) r.catch((e) => log('render err', e)); } catch (e) { log('render err', e); }
    };
    function placePanel() { const w = panel.offsetWidth, h = panel.offsetHeight, saved = loadPos(); let x = saved && typeof saved.left === 'number' ? saved.left : (window.innerWidth - w) / 2; let y = saved && typeof saved.top === 'number' ? saved.top : (window.innerHeight - h) / 2; x = Math.max(6, Math.min(window.innerWidth - w - 6, x)); y = Math.max(6, Math.min(window.innerHeight - h - 6, y)); panel.style.left = x + 'px'; panel.style.top = y + 'px'; }

    function clampPanel() {
      if (!panel || !panel.classList.contains('open')) return;
      const w = panel.offsetWidth, h = panel.offsetHeight;
      const maxX = Math.max(6, window.innerWidth - w - 6), maxY = Math.max(6, window.innerHeight - h - 6);
      panel.style.left = Math.max(6, Math.min(maxX, parseFloat(panel.style.left) || 0)) + 'px';
      panel.style.top = Math.max(6, Math.min(maxY, parseFloat(panel.style.top) || 0)) + 'px';
    }
    function togglePanel(force) { const open = force != null ? force : !panel.classList.contains('open'); hideTip(); for (const sel of [...openSelects]) sel.close(); panel.classList.toggle('open', open); if (open) { if (!positioned) { placePanel(); positioned = true; } renderActiveTab(); requestAnimationFrame(clampPanel); } }
    function enableDrag(handle) {
      let dr = false, ox = 0, oy = 0;
      handle.addEventListener('pointerdown', (e) => { if (e.target.closest('.du-x')) return; dr = true; const r = panel.getBoundingClientRect(); ox = e.clientX - r.left; oy = e.clientY - r.top; panel.style.transition = 'none'; try { handle.setPointerCapture(e.pointerId); } catch (_) {} });
      handle.addEventListener('pointermove', (e) => { if (!dr) return; const w = panel.offsetWidth, h = panel.offsetHeight; panel.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, e.clientX - ox)) + 'px'; panel.style.top = Math.max(6, Math.min(window.innerHeight - h - 6, e.clientY - oy)) + 'px'; });
      const end = () => { if (!dr) return; dr = false; panel.style.transition = ''; savePos({ left: parseFloat(panel.style.left), top: parseFloat(panel.style.top) }); };
      handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
    }
    function buildPanel() {
      injectBaseStyle();
      panel = el('div', { id: 'du-panel' });
      const head = el('div', { className: 'du-head' });
      head.innerHTML = `<div class="du-brand"><span class="du-g">${icon('gear', 18)}</span><div class="du-title">Oráculo X</div></div><button class="du-x" title="Fechar">${icon('x', 16)}</button>`;
      head.querySelector('.du-x').onclick = () => togglePanel(false);
      panel.appendChild(head); enableDrag(head);
      const tabsBar = el('div', { className: 'du-tabs' }); tabButtons = [];
      tabs.forEach((t, i) => { const btn = el('button', { className: 'du-tab' + (i === 0 ? ' active' : '') }); btn.innerHTML = `${icon(t.icon, 14)}<span>${t.name}</span>`; btn.onclick = () => { activeTab = i; tabButtons.forEach((b) => b.classList.remove('active')); btn.classList.add('active'); renderActiveTab(); }; tabButtons.push(btn); tabsBar.appendChild(btn); });
      panel.appendChild(tabsBar);
      panelBody = el('div', { className: 'du-body' });
      panel.appendChild(panelBody);
      document.body.appendChild(panel);
      jobsRoot();

      try { new ResizeObserver(() => clampPanel()).observe(panel); } catch (_) {}
    }

    const NAV_LABELS = ['Missões', 'Missôes', 'Missions', 'Quests'];
    function findNavRow() { const nodes = document.querySelectorAll('[class*="channel_"], [class*="link_"], nav a, nav li'); for (const node of nodes) { const t = (node.textContent || '').trim(); if (NAV_LABELS.includes(t)) return node.closest('li') || node.closest('a') || node; } return null; }
    function buildNavItem() { const item = el('div', { id: NAV_ID }); item.setAttribute('role', 'button'); item.setAttribute('tabindex', '0'); item.innerHTML = `<div class="du-ico">${GEAR_FILLED}</div><div class="du-lbl">Oráculo X</div>`; item.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); togglePanel(); }); return item; }
    function insertNavItem() { if (document.getElementById(NAV_ID)) return; const row = findNavRow(); if (!row || !row.parentNode) return; row.parentNode.insertBefore(buildNavItem(), row.nextSibling); log('sidebar item inserido.'); }
    let navTimer = null;
    const scheduleNav = () => { if (navTimer) return; navTimer = setTimeout(() => { navTimer = null; if (!document.getElementById(NAV_ID)) insertNavItem(); }, 300); };

    function start() {
      getRequire(); initTooltips(); initImgFallback(); buildPanel(); insertNavItem();
      new MutationObserver(scheduleNav).observe(document.body, { childList: true, subtree: true });
      window.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !panel.classList.contains('open')) return;
        if (document.getElementById('du-modalbg') || document.querySelector('.du-dd')) return; // o modal/menu fecha primeiro
        togglePanel(false);
      });
      window.addEventListener('resize', clampPanel);
      applyEnabledOpts();
      startQuestWatch();
      if (duUpdate) onUpdateInfo(duUpdate, false);
      const u = currentUser(); if (u) { MY_ID = u.id; if (!cache.get('profile')) loadProfile(); }
      window.DiscordUtils = { version: DU_VERSION, netStats, find, findByProps, findByMethods, Stores, req, getToken, jobs, settings: NSET, loadOrbs, questWatchTick, open: () => togglePanel(true), async debug() { const info = { webpack: !!getRequire(), hasToken: !!getToken(), user: currentUser(), devtools: { enabled: !!NSET.devtools, activeThisSession: !!window.__DU_DEVTOOLS_ACTIVE__ }, jobs: jobs.length }; console.log(`[${NS}] debug`, info); return info; } };
      log('pronto.');
    }
    function waitAndStart(tries = 0) { if (tries > 150) { log('desisti de esperar o Discord.'); return; } if (document.body && window.webpackChunkdiscord_app) { start(); return; } setTimeout(() => waitAndStart(tries + 1), 300); }
    waitAndStart();
    log('renderer.js carregado.');
  })();
  }
}


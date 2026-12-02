/*!
 * Beatdeck stage runtime v2.0 — persistent-cast engine + window.__beatdeck v1.0 contract.
 * MIT License. Copy this file next to your deck (or inline it); bundle-share.mjs inlines it automatically.
 *
 * The idea: one stage, one cast. Actors live inside #world for the whole talk. Each beat only
 * declares where every actor stands (x, y, scale, rotation, opacity, classes, size); the browser
 * tweens them there from wherever they were. Text lives on a separate layer and is keyed, so a
 * line that does not change stays put and numbers roll on from their previous value.
 */
(function () {
  'use strict';

  const W = 1920;
  const H = 1080;
  const params = new URLSearchParams(location.search);
  const MODE = { still: params.has('still'), video: params.has('video'), bare: params.has('bare') };
  const LIVE = !MODE.still && !MODE.video && !MODE.bare;

  const BASE_CSS = `
:root{--bd-ease:cubic-bezier(.16,1,.3,1);--bd-move:1.4s;--bd-fade:.9s;--bd-cam:1.6s;--bd-accent:#E8452C;--bd-paper:#FFFFFF;--bd-ink:#15171A;--bd-chrome-font:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang TC","Noto Sans TC",sans-serif}
html,body{margin:0;height:100%;overflow:hidden;background:var(--bd-viewport,#0E0F11)}
#viewport{position:fixed;inset:0;overflow:hidden}
#stage{position:absolute;left:50%;top:50%;width:1920px;height:1080px;transform-origin:center center;overflow:hidden;background:var(--bd-paper);color:var(--bd-ink)}
#world{position:absolute;left:0;top:0;width:1px;height:1px;transform-origin:0 0;transition:transform var(--bd-cam) var(--bd-ease);will-change:transform}
.cast{position:absolute;left:0;top:0;opacity:var(--o,0);
  transform:translate(var(--x,960px),var(--y,540px)) translate(-50%,-50%) rotate(var(--r,0deg)) scale(var(--s,1));
  transition:transform var(--bd-move) var(--bd-ease) var(--d,0ms),opacity var(--bd-fade) var(--bd-ease) var(--d,0ms),
    width var(--bd-move) var(--bd-ease) var(--d,0ms),height var(--bd-move) var(--bd-ease) var(--d,0ms),
    border-radius var(--bd-move) var(--bd-ease) var(--d,0ms),background-color var(--bd-fade) var(--bd-ease) var(--d,0ms),
    color var(--bd-fade) var(--bd-ease) var(--d,0ms),border-color var(--bd-fade) var(--bd-ease) var(--d,0ms),
    box-shadow var(--bd-fade) var(--bd-ease) var(--d,0ms),filter var(--bd-fade) var(--bd-ease) var(--d,0ms),
    clip-path var(--bd-move) var(--bd-ease) var(--d,0ms);
  will-change:transform,opacity}
#bd-text,#bd-text-out{position:absolute;inset:0;pointer-events:none}
.bd-tx{position:absolute;transition:left var(--bd-move) var(--bd-ease),top var(--bd-move) var(--bd-ease),opacity .5s ease}
.bd-tx.bd-enter{animation:bd-rise .9s var(--bd-ease) both;animation-delay:calc(var(--bd-base,0ms) + var(--d,0ms))}
.bd-tx.bd-enter:has(.bd-ln){animation-name:bd-fade}
.bd-tx.bd-swap{animation:bd-fade .5s ease both;animation-delay:var(--bd-base,0ms)}
#bd-text-out>.bd-tx{animation:bd-out .28s ease-in both}
#bd-text-out>.bd-tx *{animation:none!important}
.bd-ln{display:block;overflow:hidden;padding-bottom:.06em}
.bd-ln>span{display:block;animation:bd-mask 1.05s var(--bd-ease) both;animation-delay:calc(var(--bd-base,0ms) + var(--d,0ms) + var(--ld,0ms))}
@keyframes bd-rise{from{opacity:0;transform:translateY(28px);filter:blur(6px)}}
@keyframes bd-fade{from{opacity:0}}
@keyframes bd-mask{from{transform:translateY(105%)}}
@keyframes bd-out{to{opacity:0;transform:translateY(-14px);filter:blur(5px)}}
#stage.bd-snap .cast,#stage.bd-snap #world,#stage.bd-snap .bd-tx{transition:none!important}
#bd-veil{position:absolute;inset:0;background:var(--bd-paper);opacity:0;pointer-events:none;transition:opacity .2s ease;z-index:50}
#bd-veil.on{opacity:1;transition-duration:.18s}
#bd-progress{position:absolute;left:0;bottom:0;width:100%;height:4px;background:var(--bd-accent);transform-origin:left;transform:scaleX(0);transition:transform .8s var(--bd-ease);z-index:40}
#subtitle{position:absolute;left:50%;bottom:64px;transform:translateX(-50%);max-width:1500px;padding:14px 28px;border-radius:10px;background:rgba(10,10,12,.78);color:#fff;font:500 34px/1.45 var(--bd-chrome-font);text-align:center;display:none;z-index:45}
#subtitle.on{display:block}
#cam-safe{position:absolute;right:0;bottom:0;width:400px;height:300px;border:3px dashed var(--bd-accent);background:rgba(232,69,44,.08);display:none;z-index:46;box-sizing:border-box}
#cam-safe.on{display:block}
#cam-safe::after{content:"camera";position:absolute;left:14px;top:10px;font:600 18px var(--bd-chrome-font);color:var(--bd-accent);letter-spacing:.08em;text-transform:uppercase}
#hud{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);font:13px var(--bd-chrome-font);color:#cfd2d8;background:rgba(14,15,17,.82);padding:7px 14px;border-radius:999px;opacity:0;transition:opacity .6s;z-index:60;pointer-events:none;white-space:nowrap}
#hud.on{opacity:1}
#notes{position:fixed;right:0;top:0;bottom:0;width:min(440px,40vw);background:#121316;color:#e8e9ec;font:16px/1.6 var(--bd-chrome-font);padding:26px 28px;box-sizing:border-box;transform:translateX(100%);transition:transform .35s var(--bd-ease);z-index:70;overflow:auto}
#notes.on{transform:none}
#notes .bd-meta{font-size:13px;color:#9aa0aa;letter-spacing:.04em}
#notes .bd-say{font-size:21px;line-height:1.6;margin-top:14px}
#notes .bd-note{font-size:15px;color:#b8bcc4;margin-top:18px;border-top:1px solid #2a2c31;padding-top:14px}
#notes .bd-next{font-size:14px;color:#80868f;margin-top:18px}
#bd-blank{position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .4s;z-index:80}
#bd-blank.on{opacity:1}
body.still *,body.still *::before,body.still *::after{transition:none!important;animation:none!important}
body.still #hud,body.still #notes,body.still #cam-safe,body.still #subtitle,body.still #bd-progress,body.still #bd-blank,
body.video #hud,body.video #notes,body.video #cam-safe,body.video #bd-blank,body.video #bd-progress,
body.bare #hud,body.bare #notes,body.bare #cam-safe,body.bare #subtitle,body.bare #bd-progress,body.bare #bd-blank{display:none!important}
`;

  const $ = (sel, root = document) => root.querySelector(sel);
  const make = (tag, attrs = {}, parent) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (parent) parent.appendChild(el);
    return el;
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const expoOut = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

  function injectBaseCss() {
    if (document.getElementById('beatdeck-base')) return;
    const style = document.createElement('style');
    style.id = 'beatdeck-base';
    style.textContent = BASE_CSS;
    document.head.insertBefore(style, document.head.firstChild);
  }

  /** Create `n` children inside `container` (an element or selector) and mark it as a cast group. */
  function spawn(container, n, className = '') {
    const host = typeof container === 'string' ? $(container) : container;
    if (!host) throw new Error(`Beatdeck.spawn: container not found: ${container}`);
    if (!host.dataset.group) throw new Error('Beatdeck.spawn: container needs data-group="name"');
    for (let i = 0; i < n; i += 1) make('div', className ? { class: className } : {}, host);
    return host;
  }

  /** Line-mask reveal: each string becomes a masked line rising into place, staggered by `step` ms. */
  function lines(list, delay = 0, step = 160) {
    const arr = Array.isArray(list) ? list : String(list).split(/<br\s*\/?>/i);
    return arr.map((t, k) => `<span class="bd-ln"><span style="--ld:${delay + k * step}ms">${t}</span></span>`).join('');
  }

  /** A number that rolls from its previous on-screen value (same text key) to `to`. */
  function count(to, opts = {}) {
    const dec = opts.dec ?? 0;
    const attrs = [`data-count="${to}"`, `data-dec="${dec}"`];
    if (opts.from !== undefined) attrs.push(`data-from="${opts.from}"`);
    if (opts.plain) attrs.push('data-plain="1"');
    return `<span ${attrs.join(' ')}>${format(to, dec, opts.plain)}</span>`;
  }

  function format(v, dec, plain) {
    const n = Number(v);
    if (plain) return n.toFixed(dec);
    return n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function stage(config) {
    if (!config || !Array.isArray(config.beats) || config.beats.length === 0) {
      throw new Error('Beatdeck.stage: config.beats must be a non-empty array');
    }
    injectBaseCss();
    if (MODE.still) document.body.classList.add('still');
    if (MODE.video) document.body.classList.add('video');
    if (MODE.bare) document.body.classList.add('bare');

    const stageEl = $('#stage');
    if (!stageEl) throw new Error('Beatdeck.stage: #stage not found');
    let viewport = $('#viewport');
    if (!viewport) {
      viewport = make('div', { id: 'viewport' });
      stageEl.parentNode.insertBefore(viewport, stageEl);
      viewport.appendChild(stageEl);
    }
    const world = $('#world') || make('div', { id: 'world' }, stageEl);
    const textOut = $('#bd-text-out') || make('div', { id: 'bd-text-out' }, stageEl);
    const textLayer = $('#bd-text') || make('div', { id: 'bd-text' }, stageEl);
    const veil = make('div', { id: 'bd-veil' }, stageEl);
    const progress = make('div', { id: 'bd-progress' }, stageEl);
    const subtitle = $('#subtitle') || make('div', { id: 'subtitle' }, stageEl);
    const camSafe = $('#cam-safe') || make('div', { id: 'cam-safe' }, stageEl);
    const hud = make('div', { id: 'hud' }, document.body);
    hud.textContent = '→ / Space next   ← back   F fullscreen   N notes   C camera box   B blank';
    const notes = make('aside', { id: 'notes' }, document.body);
    const blank = make('div', { id: 'bd-blank' }, document.body);

    const beats = config.beats;
    const meta = Object.assign({ title: document.title || 'Beatdeck', width: W, height: H, speechRate: 3.6 }, config.meta || {});

    // ---------- cast registry ----------
    const actors = new Map(); // id -> element
    const groups = new Map(); // group name -> [ids]
    world.querySelectorAll('[data-cast]').forEach((el) => {
      el.classList.add('cast');
      actors.set(el.dataset.cast, el);
    });
    world.querySelectorAll('[data-group]').forEach((host) => {
      const name = host.dataset.group;
      const ids = [];
      Array.from(host.children).forEach((el, i) => {
        const id = `${name}.${i}`;
        el.classList.add('cast');
        el.dataset.member = id;
        actors.set(id, el);
        ids.push(id);
      });
      groups.set(name, ids);
    });

    const own = new WeakMap(); // classes the author wrote in HTML; the engine never removes these
    actors.forEach((el) => own.set(el, new Set(el.classList)));

    const initialOf = (el) => ({
      x: Number(el.dataset.x ?? W / 2),
      y: Number(el.dataset.y ?? H / 2),
      s: 1, r: 0, o: 0, cls: '', d: 0, w: null, h: null, vars: {},
    });
    // data-stay: once on stage, an actor holds its last state when a beat doesn't mention it
    // (protagonists, props a character has collected). It still exits on an explicit null.
    const stays = (id) => {
      const el = actors.get(id);
      if (el.hasAttribute('data-stay')) return true;
      const host = el.parentElement && el.parentElement.closest('[data-group]');
      return Boolean(el.dataset.member && host && host.hasAttribute('data-stay'));
    };
    const RESERVED = new Set(['--x', '--y', '--s', '--r', '--o', '--d']);
    const mergeVars = (prev, next) => {
      if (!next) return prev;
      const out = { ...prev };
      for (const [k, v] of Object.entries(next)) {
        if (RESERVED.has(k)) { console.error(`Beatdeck: vars cannot set the engine's own "${k}"; use the state field instead`); continue; }
        if (v === null) delete out[k]; else out[k] = String(v);
      }
      return out;
    };

    function specFor(beat, id) {
      if (beat.cast && Object.prototype.hasOwnProperty.call(beat.cast, id)) return beat.cast[id];
      const dot = id.lastIndexOf('.');
      if (dot > 0) {
        const name = id.slice(0, dot);
        const fn = beat.groups && beat.groups[name];
        if (typeof fn === 'function') {
          const i = Number(id.slice(dot + 1));
          return fn(i, groups.get(name).length); // undefined = not mentioned this beat; null = exit
        }
      }
      return undefined;
    }

    function keeps(beat, id) {
      if (beat.keep === true) return true;
      if (!Array.isArray(beat.keep)) return false;
      const dot = id.lastIndexOf('.');
      return beat.keep.includes(id) || (dot > 0 && beat.keep.includes(id.slice(0, dot)));
    }

    // Validate beat specs once: unknown actor or group names are authoring bugs.
    beats.forEach((b, i) => {
      Object.keys(b.cast || {}).forEach((id) => {
        if (!actors.has(id)) console.error(`Beatdeck: beat ${i + 1} sets unknown actor "${id}"`);
      });
      Object.keys(b.groups || {}).forEach((g) => {
        if (!groups.has(g)) console.error(`Beatdeck: beat ${i + 1} sets unknown group "${g}"`);
      });
    });

    /** Fold beats 0..n so any beat resolves to the same state no matter how we got there. */
    function resolve(n) {
      let prev = new Map();
      actors.forEach((el, id) => prev.set(id, initialOf(el)));
      for (let k = 0; k <= n; k += 1) {
        const b = beats[k];
        const next = new Map();
        actors.forEach((el, id) => {
          const pv = prev.get(id);
          const st = specFor(b, id);
          if (st === null) {
            next.set(id, { ...pv, o: 0, d: 0 }); // explicit exit, even when the group is kept
          } else if (st) {
            next.set(id, {
              x: st.x ?? pv.x, y: st.y ?? pv.y,
              // w/h carry over when omitted (or undefined); pass null to return to the CSS size.
              w: st.w !== undefined ? st.w : pv.w, h: st.h !== undefined ? st.h : pv.h,
              s: st.s ?? 1, r: st.r ?? 0, o: st.o ?? 1, cls: st.cls ?? '', d: st.d ?? 0,
              vars: mergeVars(pv.vars, st.vars), // CSS custom properties carry over; null removes one
            });
          } else if (keeps(b, id) || stays(id)) {
            next.set(id, { ...pv, d: 0 });
          } else {
            next.set(id, { ...pv, o: 0, d: 0 }); // exit in place; re-enters from here later
          }
        });
        prev = next;
      }
      return prev;
    }

    const applied = new WeakMap(); // el -> classes the engine added
    const appliedVars = new WeakMap(); // el -> CSS custom properties the engine set
    function applyActor(el, st) {
      el.style.setProperty('--x', `${st.x}px`);
      el.style.setProperty('--y', `${st.y}px`);
      el.style.setProperty('--s', String(st.s));
      el.style.setProperty('--r', `${st.r}deg`);
      el.style.setProperty('--o', String(st.o));
      el.style.setProperty('--d', `${st.d}ms`);
      const prevVars = appliedVars.get(el) || {};
      Object.keys(prevVars).forEach((k) => { if (!(k in st.vars)) el.style.removeProperty(k); });
      Object.entries(st.vars).forEach(([k, v]) => el.style.setProperty(k, v));
      appliedVars.set(el, st.vars);
      el.style.width = st.w != null ? `${st.w}px` : '';
      el.style.height = st.h != null ? `${st.h}px` : '';
      const want = String(st.cls || '').split(/\s+/).filter(Boolean);
      const had = applied.get(el) || [];
      const mine = own.get(el);
      had.forEach((c) => { if (!want.includes(c) && !(mine && mine.has(c))) el.classList.remove(c); });
      want.forEach((c) => el.classList.add(c));
      applied.set(el, want);
    }

    function camOf(b) {
      const c = b.cam || [W / 2, H / 2, 1];
      const [x, y, z] = Array.isArray(c) ? c : [c.x ?? W / 2, c.y ?? H / 2, c.z ?? 1];
      return `translate(${W / 2}px,${H / 2}px) scale(${z}) translate(${-x}px,${-y}px)`;
    }

    function applyWorld(n) {
      const states = resolve(n);
      states.forEach((st, id) => applyActor(actors.get(id), st));
      world.style.transform = camOf(beats[n]);
    }

    function snap(fn) {
      stageEl.classList.add('bd-snap');
      fn();
      void stageEl.offsetWidth;
      stageEl.classList.remove('bd-snap');
    }

    // ---------- intra-beat timeline (rare: most motion should be actors moving) ----------
    let timers = [];
    let rafs = [];
    function clearTimeline() {
      timers.forEach(clearTimeout);
      rafs.forEach(cancelAnimationFrame);
      timers = [];
      rafs = [];
    }
    function at(ms, fn, { liveOnly = false } = {}) {
      if (MODE.still) { if (!liveOnly) fn(); return; }
      if (ms <= 0) { fn(); return; }
      timers.push(setTimeout(fn, ms));
    }
    function animateValue(ms, onFrame, { liveOnly = false, ease = expoOut } = {}) {
      if (MODE.still) { if (!liveOnly) onFrame(1); return; }
      // Read performance.now() each frame instead of the rAF timestamp: under the recorder's
      // CDP Animation.setPlaybackRate the rAF timestamp follows a differently-scaled timeline.
      const t0 = performance.now();
      const tick = () => {
        const t = clamp((performance.now() - t0) / ms, 0, 1);
        onFrame(ease(t));
        if (t < 1) rafs.push(requestAnimationFrame(tick));
      };
      rafs.push(requestAnimationFrame(tick));
    }

    // ---------- keyed text layer ----------
    const hash = (item) => `${item.html.length}:${item.html}`;
    // The same markup with every counter blanked out: equal shapes mean only numbers changed.
    const shape = (h) => String(h || '').replace(/^\d+:/, '')
      .replace(/(<span[^>]*data-count=")[^"]*("[^>]*>)[^<]*(<\/span>)/g, '$1#$2#$3');
    function rollCounters(host, previousValues, baseDelay) {
      host.querySelectorAll('[data-count]').forEach((el, idx) => {
        const to = Number(el.dataset.count);
        const dec = Number(el.dataset.dec || 0);
        const plain = Boolean(el.dataset.plain);
        let from = el.dataset.from !== undefined ? Number(el.dataset.from) : previousValues[idx];
        if (from === undefined || Number.isNaN(from)) from = 0;
        if (MODE.still || from === to) { el.textContent = format(to, dec, plain); return; }
        el.textContent = format(from, dec, plain);
        at(baseDelay + 200, () => animateValue(1100, (p) => { el.textContent = format(from + (to - from) * p, dec, plain); }));
      });
    }
    const readCounters = (el) => Array.from(el.querySelectorAll('[data-count]')).map((c) => Number(c.textContent.replace(/,/g, '')));

    let clearOutTimer = null;
    function renderText(b) {
      const seen = new Set();
      const items = (b.text || [])
        .map((t, i) => (t ? { ...t, k: t.k || `_${i}` } : null))
        .filter((t) => {
          if (!t) return false;
          if (seen.has(t.k)) { console.error(`Beatdeck: duplicate text key "${t.k}" in one beat (only the first is used)`); return false; }
          seen.add(t.k);
          return true;
        });
      const existing = new Map();
      Array.from(textLayer.children).forEach((el) => {
        if (existing.has(el.dataset.k)) el.remove(); // stray duplicate from an older render
        else existing.set(el.dataset.k, el);
      });
      const wanted = new Set(items.map((t) => t.k));

      if (!MODE.still) {
        clearTimeout(clearOutTimer);
        textOut.innerHTML = '';
      }
      let exits = 0;
      existing.forEach((el, k) => {
        if (wanted.has(k)) return;
        if (MODE.still) { el.remove(); return; }
        el.classList.remove('bd-enter', 'bd-swap');
        textOut.appendChild(el);
        exits += 1;
      });
      if (!MODE.still && exits) clearOutTimer = setTimeout(() => { textOut.innerHTML = ''; }, 420);
      const base = exits && !MODE.still ? 260 : 0;
      textLayer.style.setProperty('--bd-base', `${base}ms`);

      items.forEach((t) => {
        const style = `${t.at || ''};--d:${t.d || 0}ms`;
        const cls = `bd-tx${t.cls ? ` ${t.cls}` : ''}`;
        const h = hash(t);
        let el = existing.get(t.k);
        if (el && wanted.has(t.k)) {
          el.setAttribute('style', style);
          if (el.dataset.h === h) {
            el.className = `${cls} bd-stay`;
            // A roll from the previous beat may have been cancelled mid-way: settle it.
            el.querySelectorAll('[data-count]').forEach((c) => {
              c.textContent = format(Number(c.dataset.count), Number(c.dataset.dec || 0), Boolean(c.dataset.plain));
            });
            return;
          }
          const prevValues = readCounters(el);
          if (shape(el.dataset.h) === shape(h)) {
            // Only the numbers changed: keep the block still and roll each number on from its value.
            const probe = document.createElement('div');
            probe.innerHTML = t.html;
            const targets = Array.from(probe.querySelectorAll('[data-count]'));
            el.querySelectorAll('[data-count]').forEach((c, idx) => {
              const nt = targets[idx];
              if (!nt) return;
              c.dataset.count = nt.dataset.count;
              c.dataset.dec = nt.dataset.dec || '0';
            });
            el.className = `${cls} bd-stay`;
            el.dataset.h = h;
            rollCounters(el, prevValues, 0);
            return;
          }
          el.className = cls; // drop old animation class so the swap animation restarts
          void el.offsetWidth;
          el.className = `${cls} bd-swap`;
          el.innerHTML = t.html;
          el.dataset.h = h;
          rollCounters(el, prevValues, base);
          return;
        }
        el = make('div', { class: `${cls} bd-enter`, style, 'data-k': t.k }, textLayer);
        el.innerHTML = t.html;
        el.dataset.h = h;
        rollCounters(el, [], base + (t.d || 0));
      });
    }

    // ---------- chrome ----------
    const estimate = (b) => {
      if (typeof b.duration === 'number') return b.duration;
      const s = String(b.say || '');
      // Same counting as estimateBeatSeconds() in scripts/lib/browser.mjs, so notes and script.md agree.
      const cjkRe = /[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff]/g;
      const cjk = (s.match(cjkRe) || []).length;
      const words = (s.replace(cjkRe, ' ').match(/[A-Za-z0-9]+(?:[._'-][A-Za-z0-9]+)*/g) || []).length;
      if (!s.trim()) return 1.5;
      return Math.max(1.5, cjk / (meta.speechRate || 3.6) + words / 2.5);
    };
    function renderNotes(n) {
      const b = beats[n];
      const nx = beats[n + 1];
      const esc = (s) => String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
      notes.innerHTML = `<div class="bd-meta">${n + 1} / ${beats.length}${b.chapter ? ` · ${esc(b.chapter)}` : ''} · ~${estimate(b).toFixed(1)}s</div>`
        + `<div class="bd-say">${esc(b.say) || '<em>(no line)</em>'}</div>`
        + (b.note ? `<div class="bd-note">${esc(b.note)}</div>` : '')
        + (nx ? `<div class="bd-next">Next: ${esc(nx.say).slice(0, 90)}</div>` : '');
    }

    // Put every actor at its declared starting point (data-x / data-y), hidden, before the first beat.
    snap(() => actors.forEach((el) => applyActor(el, initialOf(el))));

    // ---------- render ----------
    let cur = -1;
    function render(index) {
      const n = clamp(Math.round(Number(index) || 0), 0, beats.length - 1);
      const b = beats[n];
      clearTimeline();
      const first = cur < 0;
      const finish = () => {
        renderText(b);
        if (typeof b.enter === 'function') {
          b.enter({ at, animateValue, isStill: MODE.still, index: n, beat: b, actor: (id) => actors.get(id), stage: stageEl });
        }
      };
      const doWorld = () => {
        if (first && !MODE.still) {
          // Give actors somewhere to come from: settle the previous beat silently, then move.
          snap(() => { if (n > 0) applyWorld(n - 1); });
        }
        if (MODE.still) snap(() => applyWorld(n));
        else applyWorld(n);
      };
      if (b.cut && !MODE.still && !first) {
        veil.classList.add('on');
        at(200, () => {
          snap(() => applyWorld(n));
          finish();
          // Behind the veil the old captions are already gone: drop their exit animation and the
          // exit delay, so nothing from the previous chapter ghosts back in as the veil lifts.
          clearTimeout(clearOutTimer);
          textOut.innerHTML = '';
          textLayer.style.setProperty('--bd-base', '0ms');
          veil.classList.remove('on');
        });
      } else {
        veil.classList.remove('on'); // a quick click during a previous cut must not leave the veil up
        doWorld();
        finish();
      }
      progress.style.transform = `scaleX(${beats.length > 1 ? n / (beats.length - 1) : 1})`;
      renderNotes(n);
      cur = n;
      if (LIVE) {
        const q = new URLSearchParams(location.search);
        q.set('p', String(n + 1));
        try {
          history.replaceState(null, '', `${location.pathname}?${q.toString()}${location.hash}`);
        } catch (err) {
          // Opaque origins (data: URLs, sandboxed iframes) and Safari's rate limit can refuse this; navigation still works.
        }
      }
    }

    function setSubtitle(text) {
      subtitle.textContent = text || '';
      subtitle.classList.toggle('on', Boolean(text) && !MODE.still && !MODE.bare);
    }

    function fit() {
      const k = Math.min(innerWidth / W, innerHeight / H);
      stageEl.style.transform = `translate(-50%,-50%) scale(${k})`;
    }
    addEventListener('resize', fit);
    fit();

    // ---------- live controls ----------
    if (LIVE) {
      const next = () => { if (cur < beats.length - 1) render(cur + 1); };
      const prev = () => { if (cur > 0) render(cur - 1); };
      // Ignore the first click only when the presenter comes back to a window they had left
      // (alt-tab, another app): that click is meant to focus, not to advance. A page that was
      // never left (fresh load, an embedded preview being clicked into) advances on the first click.
      let focusAt = -Infinity;
      let wasAway = false;
      addEventListener('blur', () => { wasAway = true; });
      document.addEventListener('visibilitychange', () => { if (document.hidden) wasAway = true; });
      const comeBack = () => { if (wasAway) { focusAt = performance.now(); wasAway = false; } };
      addEventListener('focus', comeBack);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) comeBack(); });
      addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        const k = e.key;
        if (['ArrowRight', ' ', 'PageDown', 'ArrowDown', 'Enter'].includes(k)) { e.preventDefault(); if (!e.repeat) next(); }
        else if (['ArrowLeft', 'PageUp', 'Backspace', 'ArrowUp'].includes(k)) { e.preventDefault(); if (!e.repeat) prev(); }
        else if (k === 'Home') render(0);
        else if (k === 'End') render(beats.length - 1);
        else if (k === 'f' || k === 'F') {
          if (document.fullscreenElement) document.exitFullscreen();
          else document.documentElement.requestFullscreen?.();
        } else if (k === 'n' || k === 'N') notes.classList.toggle('on');
        else if (k === 'c' || k === 'C') camSafe.classList.toggle('on');
        else if (k === 'b' || k === 'B' || k === '.') blank.classList.toggle('on');
      });
      viewport.addEventListener('click', (e) => {
        if (performance.now() - focusAt < 350) return; // first click after switching back to the window
        if (e.target.closest('a,button,input,textarea,select,[data-no-advance]')) return;
        if (e.clientX < innerWidth * 0.25) prev(); else next();
      });
      hud.classList.add('on');
      setTimeout(() => hud.classList.remove('on'), 3500);
    }

    const api = {
      version: '1.0',
      meta,
      list: () => beats.map((b, index) => ({
        index, id: b.id, chapter: b.chapter, speaker: b.speaker, say: b.say || '',
        duration: b.duration, note: b.note, pdfSkip: Boolean(b.pdfSkip), cut: Boolean(b.cut),
      })),
      current: () => cur,
      goTo: (i) => render(i),
      setSubtitle,
    };
    window.__beatdeck = api;

    const initial = clamp((parseInt(params.get('p') || '1', 10) || 1) - 1, 0, beats.length - 1);
    const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]).then(() => {
      render(initial);
      requestAnimationFrame(() => { document.body.dataset.ready = '1'; });
    });
    return api;
  }

  window.Beatdeck = { version: '2.0', stage, spawn, lines, count };
})();

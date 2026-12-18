/* drawercloud, "Night shift". One rAF loop driven by scroll, cached layout reads, transforms only.
   Every sequence can be interrupted; reduced motion jumps between frames instead of animating. */
(() => {
  'use strict';
  const d = document;
  const $ = (s, c = d) => c.querySelector(s);
  const $$ = (s, c = d) => Array.from(c.querySelectorAll(s));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs, parent) => {
    const n = d.createElementNS(SVGNS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
  let reduce = mqReduce.matches;
  const absTop = n => n.getBoundingClientRect().top + scrollY;

  // deterministic noise, so ciphertext never flickers between frames
  const hash = (x, y, s) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  const cipherColor = (i, j) => {
    if (hash(i, j, 3) > 0.965) return '#2c6c84';
    const v = 18 + Math.floor(hash(i, j, 11) * 44);
    return `rgb(${v},${v + 2},${v + 4})`;
  };

  /* ---------- the photograph: a dusk sea, painted once ---------- */
  function paintPhoto(w, h) {
    const c = d.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    const hz = Math.round(h * 0.6), sunX = w * 0.58;
    let g = x.createLinearGradient(0, 0, 0, hz);
    g.addColorStop(0, '#142036');
    g.addColorStop(0.42, '#34405e');
    g.addColorStop(0.76, '#a4553a');
    g.addColorStop(1, '#f2a65c');
    x.fillStyle = g; x.fillRect(0, 0, w, hz);
    g = x.createRadialGradient(sunX, hz - 6, 4, sunX, hz - 6, w * 0.55);
    g.addColorStop(0, 'rgba(255,214,150,0.75)');
    g.addColorStop(0.35, 'rgba(244,160,96,0.25)');
    g.addColorStop(1, 'rgba(244,160,96,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, hz);
    x.fillStyle = 'rgba(236,148,96,0.32)';
    [[0.22, 0.3, 0.3, 0.018], [0.7, 0.36, 0.26, 0.014], [0.45, 0.46, 0.34, 0.012], [0.12, 0.5, 0.2, 0.01]].forEach(([cx, cy, rw, rh]) => {
      x.beginPath(); x.ellipse(w * cx, h * cy, w * rw, h * rh, 0, 0, Math.PI * 2); x.fill();
    });
    x.fillStyle = '#ffe4b4';
    x.beginPath(); x.arc(sunX, hz - 2, w * 0.075, 0, Math.PI * 2); x.fill();
    g = x.createLinearGradient(0, hz, 0, h);
    g.addColorStop(0, '#3a3b4c');
    g.addColorStop(1, '#0c1220');
    x.fillStyle = g; x.fillRect(0, hz, w, h - hz);
    for (let i = 0; i < 44; i++) {
      const y = hz + 2 + i * ((h - hz) / 46);
      const k = 1 - i / 46;
      const width = w * 0.5 * k * (0.35 + hash(i, 1, 21) * 0.65);
      x.fillStyle = `rgba(246,178,108,${(0.62 * k).toFixed(3)})`;
      x.fillRect(sunX - width / 2 + (hash(i, 2, 21) - 0.5) * 18, y, width, 1.6);
    }
    x.fillStyle = '#10151f';
    x.beginPath();
    x.moveTo(0, hz - 30); x.lineTo(36, hz - 38); x.lineTo(70, hz - 26); x.lineTo(104, hz - 10); x.lineTo(132, hz); x.lineTo(0, hz);
    x.closePath(); x.fill();
    x.fillStyle = 'rgba(255,226,180,0.5)'; x.fillRect(132, hz, w - 132, 1);
    return c;
  }

  // photo → pixels → ciphertext; e runs 0..1
  const scratch = d.createElement('canvas');
  function drawCipher(ctx, photo, e) {
    const W = ctx.canvas.width, H = ctx.canvas.height, BS = 12;
    if (e <= 0) { ctx.imageSmoothingEnabled = true; ctx.drawImage(photo, 0, 0, W, H); return; }
    const bs = Math.max(1, Math.round(1 + clamp(e / 0.4) * (BS - 1)));
    const sw = Math.ceil(W / bs), sh = Math.ceil(H / bs);
    scratch.width = sw; scratch.height = sh;
    const sx = scratch.getContext('2d');
    sx.imageSmoothingEnabled = true;
    sx.drawImage(photo, 0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scratch, 0, 0, sw, sh, 0, 0, sw * bs, sh * bs);
    const q = clamp((e - 0.4) / 0.6);
    if (q <= 0) return;
    // ciphertext is written top to bottom, a few rows at a time, with a ragged front
    const front = q * 1.2 - 0.1;
    for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
      if (j / sh + hash(i, j, 7) * 0.12 < front) { ctx.fillStyle = cipherColor(i, j); ctx.fillRect(i * bs, j * bs, bs, bs); }
    }
    if (q < 1) {
      ctx.fillStyle = 'rgba(108, 211, 255, 0.55)';
      ctx.fillRect(0, Math.round(clamp(front) * H) - 1, W, 2);
    }
  }
  function noiseTile(cols, rows, size, seed) {
    const c = d.createElement('canvas');
    c.width = cols * size; c.height = rows * size;
    const x = c.getContext('2d');
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      x.fillStyle = cipherColor(i, j + seed); x.fillRect(i * size, j * size, size, size);
    }
    return c.toDataURL();
  }

  const PHOTO = paintPhoto(270, 360);

  /* ---------- top bar and menu ---------- */
  const bar = $('[data-bar]'), menu = $('[data-menu]');
  const setMenu = open => {
    menu.setAttribute('aria-expanded', String(open));
    menu.textContent = open ? 'Close' : 'Chapters';
    bar.classList.toggle('is-open', open);
  };
  if (menu) {
    menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
    $$('#nav-links a').forEach(a => a.addEventListener('click', () => setMenu(false)));
    d.addEventListener('keydown', e => {
      if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') { setMenu(false); menu.focus(); }
    });
    d.addEventListener('click', e => {
      if (menu.getAttribute('aria-expanded') === 'true' && !bar.contains(e.target)) setMenu(false);
    });
  }

  // where am I: the chapter under the reading line drives the readout, the index highlight and a thin progress line
  const NAV = $$('[data-nav]').map(a => ({ a, el: d.getElementById(a.getAttribute('href').slice(1)), n: ($('.bar__n', a) || {}).textContent || '' })).filter(x => x.el);
  NAV.forEach(x => { x.t = x.a.textContent.replace(x.n, '').trim(); });
  const NAV_OF = NAV.filter(x => x.n).length;
  const nowN = $('[data-now-n]'), nowT = $('[data-now-t]'), prog = $('.bar__prog');
  let here = -2;
  const barIn = $('.bar__in'), navInd = d.createElement('i');
  navInd.className = 'bar__ind'; navInd.setAttribute('aria-hidden', 'true');
  if (barIn) barIn.appendChild(navInd);
  function placeInd(instant) {
    const cur = NAV[here];
    const r = cur && cur.a.getBoundingClientRect();
    if (!r || !r.width || innerWidth < 1121) { navInd.classList.remove('is-on'); return; }
    const b = barIn.getBoundingClientRect();
    const x = r.left - b.left + 12, y = r.bottom - b.top - 6, w = Math.max(1, r.width - 24);
    if (instant || !navInd.classList.contains('is-on')) {
      // first appearance grows out of the link itself rather than flying in from the edge
      navInd.style.transition = 'none';
      navInd.style.transform = `translate3d(${x}px, ${y}px, 0) scaleX(${instant ? w : 0})`;
      void navInd.offsetWidth;
      navInd.style.transition = '';
    }
    navInd.style.transform = `translate3d(${x}px, ${y}px, 0) scaleX(${w})`;
    navInd.classList.add('is-on');
  }
  function measureNav() {
    NAV.forEach(x => { x.top = absTop(x.el); });
    C.docH = d.documentElement.scrollHeight;
    if (here >= 0) placeInd(true);
  }
  function renderNav(y) {
    if (!NAV.length) return;
    const line = y + C.vh * 0.35;
    let k = -1;
    for (let i = 0; i < NAV.length; i++) if (line >= NAV[i].top) k = i;
    if (k !== here) {
      here = k;
      NAV.forEach((x, i) => { if (i === k) x.a.setAttribute('aria-current', 'location'); else x.a.removeAttribute('aria-current'); });
      bar.classList.toggle('has-ch', k >= 0);
      if (k >= 0) { nowN.textContent = NAV[k].n ? `${NAV[k].n} / ${String(NAV_OF).padStart(2, '0')}` : ''; nowT.textContent = NAV[k].t; }
      placeInd(false);
    }
    if (prog) prog.style.transform = `scaleX(${clamp((y + C.vh - NAV[0].top) / (C.docH - NAV[0].top)).toFixed(4)})`;
  }

  const once = (nodes, fn, threshold = 0.3) => {
    if (!('IntersectionObserver' in window)) { nodes.forEach(fn); return; }
    const io = new IntersectionObserver(es => es.forEach(en => {
      if (en.isIntersecting) { fn(en.target); io.unobserve(en.target); }
    }), { threshold });
    nodes.forEach(n => io.observe(n));
  };

  /* ---------- decrypt: a short label resolves out of ciphertext, left to right, once ---------- */
  const GLYPHS = '#%&*+=<>/\\|01ABCDEFXZ';
  function decrypt(el, delay = 0, dur = 640) {
    if (!el || reduce || el.dataset.scr) return;
    el.dataset.scr = '1';
    const walk = d.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walk.nextNode()) if (walk.currentNode.nodeValue.trim()) texts.push(walk.currentNode);
    const parts = texts.map(tn => {
      const real = tn.nodeValue;
      const wrap = d.createElement('span'), r = d.createElement('span'), fx = d.createElement('span');
      wrap.className = 'scr is-scr'; r.className = 'scr__real'; fx.className = 'scr__fx';
      fx.setAttribute('aria-hidden', 'true');
      r.textContent = real; wrap.append(r, fx); tn.replaceWith(wrap);
      return { wrap, fx, real };
    });
    const total = parts.reduce((a, q) => a + q.real.length, 0) || 1;
    let t0, last = -1;
    const tick = now => {
      if (t0 === undefined) t0 = now + delay;
      const k = clamp((now - t0) / dur);
      const frame = Math.floor(now / 50);
      if (frame !== last || k >= 1) {
        last = frame;
        let at = 0;
        parts.forEach(q => {
          const n = q.real.length;
          const done = clamp(Math.round((k * 1.15 * total - at)), 0, n);
          let tail = '';
          for (let i = done; i < n; i++) tail += q.real[i] === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0];
          q.fx.textContent = q.real.slice(0, done);
          if (tail) { const i = d.createElement('i'); i.textContent = tail; q.fx.appendChild(i); }
          at += n;
        });
      }
      if (k < 1) requestAnimationFrame(tick);
      else parts.forEach(q => { q.wrap.classList.remove('is-scr'); q.fx.textContent = ''; });
    };
    requestAnimationFrame(tick);
  }

  const setLabel = (b, text) => { const t = $$('.btn__t > span', b); if (t.length) t.forEach(x => { x.textContent = text; }); else b.textContent = text; };
  /* buttons: the label is doubled so it can roll; the fill starts where the pointer came in and drains where it left */
  $$('.btn').forEach(b => {
    if (b.querySelector('.btn__t')) return;
    const label = b.textContent.trim();
    const t = d.createElement('span'), a = d.createElement('span'), c = d.createElement('span');
    t.className = 'btn__t'; a.textContent = label; c.textContent = label; c.setAttribute('aria-hidden', 'true');
    t.append(a, c); b.textContent = ''; b.appendChild(t);
  });
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const at = (b, e) => {
      const r = b.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      b.style.setProperty('--fx', `${x.toFixed(0)}px`);
      b.style.setProperty('--fy', `${y.toFixed(0)}px`);
      // reach the farthest corner, so the fill always covers the whole face
      b.style.setProperty('--fr', `${Math.ceil(Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y))) + 2}px`);
    };
    d.addEventListener('pointerover', e => {
      const b = e.target.closest && e.target.closest('.btn');
      if (!b || b.contains(e.relatedTarget)) return;
      b.classList.add('no-tr'); at(b, e); void b.offsetWidth; b.classList.toggle('no-tr', false);
      b.classList.add('is-hot');
    });
    d.addEventListener('pointerout', e => {
      const b = e.target.closest && e.target.closest('.btn');
      if (!b || b.contains(e.relatedTarget)) return;
      at(b, e); b.classList.remove('is-hot');
    });
  }

  /* small reveals: each block plays its own entrance once, when it reaches the screen */
  once($$('.ch__body, .next__truth'), n => n.classList.add('is-in'), 0.15);
  once($$('.rules'), n => { n.classList.add('is-in'); $$('.rules__k', n).forEach((k, i) => decrypt(k, 120 + i * 110, 520)); }, 0.35);
  once($$('.roadmap, .compat, .need, .path, .where'), n => n.classList.add('is-in'), 0.25);

  /* what you'll need: a checklist that counts toward phase 0. Nothing is stored; it resets when you leave */
  const meter = $('[data-need-meter]');
  if (meter) {
    const boxes = $$('.need__box'), segs = $$('.need__bar i', meter), count = $('[data-need-count]', meter);
    const PHASE0 = 'https://github.com/Jahin-Tazwar/drawercloud/tree/main/node/phase0';
    const update = () => {
      const n = boxes.filter(b => b.checked).length, all = n === boxes.length;
      segs.forEach((s, i) => s.classList.toggle('is-on', i < n));
      meter.classList.toggle('is-done', all);
      count.innerHTML = all ? `${n} of ${n}. You have everything: start with <a href="${PHASE0}">phase 0</a>.` : `${n} of ${boxes.length} ready`;
    };
    boxes.forEach(b => b.addEventListener('change', update));
    addEventListener('pageshow', update); // a restored page can come back with boxes still ticked
    meter.hidden = false;
    update();
  }

  /* ---------- glide: in-page links travel to their chapter instead of cutting to it ---------- */
  let glideRun = 0;
  const GLIDE_STOP = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  function glide(top, focusEl) {
    const max = d.documentElement.scrollHeight - innerHeight;
    top = clamp(Math.round(top), 0, max);
    const from = scrollY, dist = top - from;
    const land = () => {
      if (!focusEl) return;
      if (!focusEl.hasAttribute('tabindex')) focusEl.setAttribute('tabindex', '-1');
      focusEl.focus({ preventScroll: true });
    };
    const id = ++glideRun;
    if (reduce || Math.abs(dist) < 2) { scrollTo(0, top); land(); return; }
    // long trips take longer, but never drag: about half a second to a second and a half
    const dur = clamp(360 + Math.sqrt(Math.abs(dist)) * 9, 520, 1500);
    const cancel = () => { glideRun++; off(); };
    const off = () => GLIDE_STOP.forEach(ev => removeEventListener(ev, cancel));
    GLIDE_STOP.forEach(ev => addEventListener(ev, cancel, { passive: true }));
    const inOutQuint = k => (k < 0.5 ? 16 * k ** 5 : 1 - Math.pow(-2 * k + 2, 5) / 2);
    let t0;
    const step = now => {
      if (id !== glideRun) return;
      if (t0 === undefined) t0 = now;
      const k = clamp((now - t0) / dur);
      scrollTo(0, from + dist * inOutQuint(k));
      if (k < 1) requestAnimationFrame(step);
      else { off(); land(); }
    };
    requestAnimationFrame(step);
  }
  const padTop = () => parseFloat(getComputedStyle(d.documentElement).scrollPaddingTop) || 80;
  d.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.classList.contains('skip')) return; // the skip link jumps, as it should
    const hash = a.getAttribute('href').slice(1);
    const el = hash ? d.getElementById(hash) : null;
    if (!el) return;
    e.preventDefault();
    if (location.hash !== '#' + hash) history.pushState(null, '', '#' + hash);
    glide(hash === 'top' ? 0 : absTop(el) - padTop(), hash === 'top' ? null : el);
  });

  /* ---------- chapter titles rise out of their own baseline, once ---------- */
  // watch each title's container: a fully clipped element never counts as visible to IntersectionObserver
  // watch the chapter label beside each title (or its container): a fully clipped element never
  // counts as visible to IntersectionObserver, and a display:contents parent has no box at all
  const titleOf = new Map();
  $$('.ch__title').forEach(t => {
    const prev = t.previousElementSibling;
    titleOf.set(prev && prev.classList.contains('ch__id') ? prev : t.parentElement, t);
  });
  once([...titleOf.keys()], box => {
    titleOf.get(box).classList.add('is-in');
    const id = box.classList.contains('ch__id') ? box : $('.ch__id', box);
    if (id) { id.classList.add('is-in'); decrypt(id, 260, 700); }
  }, 0.12);

  /* ---------- 0. opening: a cold open, then the scroll takes over ---------- */
  const open = $('[data-open]');
  const O = { t: 1, sx: 0, sy: 0, mx: 0, my: 0, lastE: -1 };
  const outQuart = t => 1 - Math.pow(1 - t, 4);
  if (open) {
    O.rig = $('[data-rig]');
    O.print = $('[data-print]');
    O.ctx = $('[data-photo]').getContext('2d');
    O.copy = $('[data-open-copy]');
    O.beats = $$('[data-beat]');
    O.signal = $('[data-signal]');
    O.itel = $('.device--itel');
    O.sweep = $('[data-sweep]');
    O.scene = $('.open__scene');
    O.narrow = matchMedia('(max-width: 760px)');
    const grid = $('[data-itel-grid]');
    const tile = noiseTile(24, 32, 6, 90);
    for (let k = 0; k < 15; k++) {
      const i = d.createElement('i');
      if (k === 4) i.className = 'is-slot';
      else {
        i.style.backgroundImage = `url(${tile})`;
        i.style.backgroundSize = '420% 420%';
        i.style.backgroundPosition = `${Math.round(hash(k, 1, 5) * 100)}% ${Math.round(hash(k, 2, 5) * 100)}%`;
      }
      grid.appendChild(i);
    }
    if (!reduce) O.t = 0;
    const at = (ms, cls) => (reduce ? open.classList.add(cls) : setTimeout(() => open.classList.add(cls), ms));
    at(650, 'is-lit');
    at(950, 'is-awake');
  }
  const openP = () => clamp((scrollY - C.openTop) / Math.max(1, C.openH - C.vh));
  const fade = (p, a, b) => clamp((p - a) / (b - a));
  function renderOpen(p) {
    if (reduce) p = p < 0.2 ? 0 : p < 0.66 ? 0.45 : 1; // hold three frames
    const t = ease(p);
    // the camera starts high and close, then settles; the pointer leans it a few degrees
    const dolly = 1 - outQuart(O.t), lean = 1 - clamp(p / 0.3);
    const A = lerp(56, 40, t) + dolly * 7 - O.sy * 3.5 * lean;
    const B = lerp(-26, -16, t) - dolly * 5 + O.sx * 5 * lean;
    // on a phone the title owns the lower half; once it scrolls away the camera moves in to fill the frame
    const co = 1 - clamp(p / 0.16);
    const lift = O.narrow.matches ? 1 - co : 0;
    const S = lerp(1, 1.06, p) * (1 + dolly * 0.07) * (1 + 0.22 * lift);
    O.rig.style.transform = `translate3d(0, ${(dolly * 18 + lift * C.vh * 0.12).toFixed(1)}px, 0) rotateX(${A}deg) rotateZ(${B}deg) scale(${S.toFixed(4)})`;
    const f = 1 - ease(clamp((p - 0.12) / 0.5)); // 1 = held up to the light, 0 = in its slot
    const r = 1 - ease(clamp((p - 0.1) / 0.36)); // it turns flat to the phone first, then drops in
    const dw = C.dw, arc = Math.sin(Math.PI * f) * 0.06 * dw;
    O.print.style.transform =
      `translate3d(${(0.12 * dw * f + arc).toFixed(1)}px, ${(-0.42 * dw * f).toFixed(1)}px, ${(0.8 * dw * f).toFixed(1)}px) rotateZ(${(-B * r).toFixed(2)}deg) rotateX(${(-A * r).toFixed(2)}deg) scale(${((1 + 3.2 * f) / 4.2).toFixed(4)})`;
    // one band of light crosses the glass as the picture resolves, then rides the camera
    const sw = O.t >= 1 ? 1 : ease(clamp((O.t - 0.3) / 0.55));
    O.sweep.style.transform = `translate3d(${(-130 + 190 * sw + 30 * t).toFixed(1)}%, 0, 0)`;
    // the stage dims as it hands over to the first chapter
    O.scene.style.opacity = (1 - 0.6 * fade(p, 0.86, 1)).toFixed(3);
    // scrolling locks it into ciphertext; on load it decrypts out of ciphertext
    const eScroll = clamp((p - 0.2) / 0.36);
    const eIntro = O.t >= 1 ? 0 : 0.9 * (1 - ease(clamp((O.t - 0.2) / 0.6)));
    const e = Math.round(Math.max(eScroll, eIntro) * 48) / 48;
    if (e !== O.lastE) { drawCipher(O.ctx, PHOTO, e); O.lastE = e; }
    open.classList.toggle('is-landed', f < 0.02);
    O.copy.style.opacity = co;
    O.copy.style.transform = `translateY(${(1 - co) * -28}px)`;
    O.copy.style.visibility = co < 0.02 ? 'hidden' : '';
    const b1 = Math.min(fade(p, 0.22, 0.3), 1 - fade(p, 0.54, 0.62));
    const b2 = fade(p, 0.66, 0.74);
    [b1, b2].forEach((v, k) => {
      O.beats[k].style.opacity = v;
      O.beats[k].style.transform = `translateY(${(1 - v) * 18}px)`;
    });
    O.signal.style.strokeDashoffset = 1 - fade(p, 0.74, 1);
  }
  function coldOpen() {
    if (!open || O.t >= 1) return;
    const DUR = 2800;
    let t0;
    const tick = now => {
      if (t0 === undefined) t0 = now;
      O.t = clamp((now - t0) / DUR);
      if (scrollY < C.openTop + C.openH) renderOpen(openP());
      if (O.t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  if (open && !reduce && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    let raf = 0;
    const settle = () => {
      O.sx += (O.mx - O.sx) * 0.06;
      O.sy += (O.my - O.sy) * 0.06;
      if (scrollY < C.openTop + C.openH) renderOpen(openP());
      raf = Math.abs(O.mx - O.sx) + Math.abs(O.my - O.sy) > 0.002 ? requestAnimationFrame(settle) : 0;
    };
    addEventListener('pointermove', e => {
      O.mx = (e.clientX / innerWidth) * 2 - 1;
      O.my = (e.clientY / innerHeight) * 2 - 1;
      if (!raf) raf = requestAnimationFrame(settle);
    }, { passive: true });
  }

  /* ---------- 1. discovery: the plates ink themselves once ---------- */
  once($$('[data-ink]'), n => n.classList.add('is-inked'), 0.25);

  /* ---------- 2. inside: six illustrated plates that pull apart as you read ---------- */
  const stackSvg = $('[data-stack-svg]');
  const ST = { gap: 16, k: -1, hot: -1, plates: [], played: false };
  if (stackSvg) {
    const LAYERS = [
      ['Android 14 Go', 'stock, unrooted'], ['Termux', 'Linux, as an app'], ['PostgreSQL 18', 'the records'],
      ['versitygw', 'S3 on the disk'], ['museum', "Ente's server"]
    ];
    const cx = 172, a = 130, b = 65, t = 9, base = 600;
    ST.base = base;
    // a flat 168 x 168 drawing, laid onto the plate's top face
    const ISO = `matrix(${a / 168} ${b / 168} ${-a / 168} ${b / 168} ${cx} ${-b})`;
    const defs = svg('defs', {}, stackSvg);
    const lg = svg('linearGradient', { id: 'pl-top', x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    svg('stop', { offset: 0, 'stop-color': '#24272a' }, lg);
    svg('stop', { offset: 1, 'stop-color': '#111214' }, lg);
    const rg = svg('radialGradient', { id: 'pl-floor' }, defs);
    svg('stop', { offset: 0, 'stop-color': '#000', 'stop-opacity': 0.75 }, rg);
    svg('stop', { offset: 1, 'stop-color': '#000', 'stop-opacity': 0 }, rg);
    svg('ellipse', { cx, cy: base + 22, rx: 168, ry: 70, fill: 'url(#pl-floor)' }, stackSvg);

    const R = (g, x, y, w, h, cls, rx = 0) => svg('rect', { x, y, width: w, height: h, rx, class: cls }, g);
    const L = (g, dd, cls) => svg('path', { d: dd, class: cls }, g);
    const T = (g, x, y, txt, cls, anchor = 'start') => { const n = svg('text', { x, y, class: cls, 'text-anchor': anchor }, g); n.textContent = txt; return n; };
    const C2 = (g, x, y, r, cls) => svg('circle', { cx: x, cy: y, r, class: cls }, g);
    const ART = [
      g => { // Android: the board underneath everything
        R(g, 10, 10, 148, 148, 'a-edge', 16);
        R(g, 60, 60, 48, 48, 'a-chip', 4); T(g, 84, 89, 'SoC', 'a-t', 'middle');
        for (let i = 0; i < 6; i++) {
          const o = 66 + i * 7.2;
          L(g, `M${o} 60 V52 M${o} 108 V116 M60 ${o} H52 M108 ${o} H116`, 'a-pin');
        }
        R(g, 22, 22, 36, 20, 'a-chip', 2); T(g, 40, 35, 'RAM', 'a-t', 'middle');
        R(g, 110, 22, 36, 28, 'a-chip', 2); T(g, 128, 39, 'flash', 'a-t', 'middle');
        L(g, 'M58 32 H80 V52 M110 36 H92 V52 M84 116 V134 H36 V60 M116 92 H140 V132', 'a-trace');
        T(g, 22, 150, 'Android 14 Go', 'a-t');
      },
      g => { // Termux: a Linux userland, as an app
        R(g, 14, 16, 140, 136, 'a-edge', 8);
        L(g, 'M14 32 H154', 'a-trace');
        [24, 32, 40].forEach(x => C2(g, x, 24, 2.4, 'a-dot'));
        ['$ pg_ctl start', '$ versitygw …', '$ ./museum', '$ sshd -p 8022'].forEach((s, i) => T(g, 22, 54 + i * 19, s, 'a-t a-mono'));
        T(g, 22, 130, '$', 'a-t a-mono'); R(g, 32, 121, 6, 11, 'a-cursor');
      },
      g => { // PostgreSQL: who owns each file, and its locked key
        R(g, 16, 18, 136, 132, 'a-edge', 6);
        R(g, 16, 18, 136, 20, 'a-head', 6);
        T(g, 24, 32, 'file', 'a-t'); T(g, 68, 32, 'owner', 'a-t'); T(g, 110, 32, 'key', 'a-t');
        R(g, 17, 75, 134, 18, 'a-row');
        for (let r = 1; r < 7; r++) L(g, `M16 ${38 + r * 18.6} H152`, 'a-trace');
        L(g, 'M62 38 V150 M104 38 V150', 'a-trace');
        for (let r = 0; r < 6; r++) [[22, 34], [68, 30], [110, 36]].forEach(([x, w], c) =>
          R(g, x, 44 + r * 18.6, Math.round(w * (0.45 + hash(r, c, 31) * 0.55)), 6, 'a-bar', 2));
      },
      g => { // versitygw: objects on the itel's disk, one slot waiting
        for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
          const x = 22 + c * 26, y = 22 + r * 26;
          if (r === 2 && c === 2) { R(g, x, y, 20, 20, 'a-slot', 3); continue; }
          R(g, x, y, 20, 20, 'a-obj', 3).style.fill = cipherColor(c + 40, r + 52);
        }
        T(g, 22, 160, '~/cloud/s3', 'a-t a-mono');
      },
      g => { // museum: hands out upload addresses, keeps the books
        C2(g, 84, 84, 26, 'a-ring'); C2(g, 84, 84, 15, 'a-ring a-ring--in'); C2(g, 84, 84, 5, 'a-core');
        [[84, 20, 92, 30, 'start', 'upload URL'], [148, 84, 140, 98, 'end', 'owners'], [84, 148, 92, 144, 'start', 'locked keys'], [20, 84, 28, 98, 'start', ':8080']]
          .forEach(([x, y, lx, ly, an, s]) => {
            const dx = x - 84, dy = y - 84, n = Math.hypot(dx, dy);
            L(g, `M${84 + (dx / n) * 26} ${84 + (dy / n) * 26} L${x} ${y}`, 'a-trace');
            C2(g, x, y, 4, 'a-node'); T(g, lx, ly, s, 'a-t', an);
          });
      }
    ];

    // Tailscale is not a floor of the stack: it is the fence around all of it
    const fenceBack = svg('g', { class: 'fence fence--back' }, stackSvg);
    ST.plates = LAYERS.map(([name, job], i) => {
      const g = svg('g', { class: 'pl' }, stackSvg);
      svg('path', { class: 'pl__l', d: `M${cx - a} 0 L${cx} ${b} L${cx} ${b + t} L${cx - a} ${t} Z` }, g);
      svg('path', { class: 'pl__r', d: `M${cx} ${b} L${cx + a} 0 L${cx + a} ${t} L${cx} ${b + t} Z` }, g);
      svg('path', { class: 'pl__top', d: `M${cx} ${-b} L${cx + a} 0 L${cx} ${b} L${cx - a} 0 Z` }, g);
      ART[i](svg('g', { class: 'art', transform: ISO }, g));
      svg('path', { class: 'pl__flash', d: `M${cx} ${-b} L${cx + a} 0 L${cx} ${b} L${cx - a} 0 Z` }, g);
      svg('path', { class: 'pl__lead', d: `M${cx + a + 6} 0 H${cx + a + 36}` }, g);
      T(g, cx + a + 44, 4, name, 'pl__name');
      T(g, cx + a + 44, 21, job, 'pl__job');
      return g;
    });

    const fence = svg('g', { class: 'fence' }, stackSvg);
    const FA = a + 24, FB = b + 12;
    const fp = {};
    ['face', 'top', 'edge'].forEach(k => { fp[k] = svg('path', { class: 'fence__' + k }, k === 'face' ? fenceBack : fence); });
    fp.back = svg('path', { class: 'fence__back' }, fenceBack);
    svg('path', { class: 'pl__lead fence__lead' }, fence);
    const fName = T(fence, cx + a + 44, 0, 'Tailscale', 'pl__name');
    const fJob = T(fence, cx + a + 44, 0, 'around all of it, the only door', 'pl__job');
    ST.fence = fence;
    ST.fenceTop = () => ST.plateY(4) - b - 14 - ST.gap * 0.3;
    ST.placeFence = () => {
      const yT = ST.fenceTop(), yB = base + t + 12;
      const L = cx - FA, R = cx + FA;
      fp.top.setAttribute('d', `M${cx} ${yT - FB} L${R} ${yT} L${cx} ${yT + FB} L${L} ${yT} Z`);
      fp.edge.setAttribute('d', `M${L} ${yT} V${yB} L${cx} ${yB + FB} L${R} ${yB} V${yT} M${cx} ${yT + FB} V${yB + FB}`);
      fp.back.setAttribute('d', `M${L} ${yB} L${cx} ${yB - FB} L${R} ${yB} M${cx} ${yT - FB} V${yB - FB}`);
      fp.face.setAttribute('d', `M${L} ${yT} L${cx} ${yT + FB} L${R} ${yT} V${yB} L${cx} ${yB + FB} L${L} ${yB} Z`);
      fence.querySelector('.fence__lead').setAttribute('d', `M${R + 6} ${yT} H${cx + a + 36}`);
      fName.setAttribute('y', yT + 4); fJob.setAttribute('y', yT + 21);
    };

    // the photo: a lit tile that drops through the fence and museum, and lands in versitygw's empty slot
    const beam = svg('g', { class: 'beam' });
    svg('path', { class: 'beam__trail', d: `M${cx} -4 V-90` }, beam);
    const tileG = svg('g', { transform: ISO }, beam);
    R(tileG, 74, 74, 20, 20, 'beam__tile', 3);
    ST.beam = beam;
    ST.plateY = i => base - i * ST.gap;
    ST.place = () => {
      ST.plates.forEach((g, i) => {
        g.style.transform = `translate(0px, ${ST.plateY(i) - (ST.hot === i ? 12 : 0)}px)`;
      });
      ST.placeFence();
    };

    ST.drop = () => {
      ST.played = true;
      const done = () => {
        ST.plates[3].appendChild(beam); beam.style.transform = 'translate(0px, 0px)'; beam.classList.add('is-landed');
        ST.plates[3].classList.add('is-holding');
        setTimeout(() => ST.plates[2].classList.add('is-recorded'), reduce ? 0 : 450);
      };
      if (reduce) { done(); return; }
      const DUR = 1700;
      let t0, last = ST.plates.length, crossed = false;
      const step = now => {
        if (t0 === undefined) t0 = now;
        const q = clamp((now - t0) / DUR);
        const yF = ST.fenceTop(), y0 = yF - 150, y1 = ST.plateY(3);
        const yb = lerp(y0, y1, q * q * (3 - 2 * q));
        if (!crossed && yb >= yF) { crossed = true; fence.classList.add('is-pass'); }
        let k = 4;
        for (let i = 0; i < 5; i++) if (ST.plateY(i) >= yb - 0.5) k = i;
        if (k !== last) {
          for (let i = k + 1; i <= Math.min(4, last); i++) {
            const pl = ST.plates[i];
            pl.classList.remove('is-pass'); void pl.getBBox(); pl.classList.add('is-pass');
          }
          ST.plates[k].appendChild(beam); last = k;
        }
        beam.style.transform = `translate(0px, ${yb - ST.plateY(k)}px)`;
        if (q < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    };

    const layers = $$('[data-layers] details');
    const openIdx = () => { let k = -1; layers.forEach((dt, i) => { if (dt.open) k = i; }); return k; };
    const setHot = i => {
      ST.hot = i;
      stackSvg.classList.toggle('has-hot', i >= 0);
      ST.plates.forEach((g, k) => g.classList.toggle('is-hot', k === i));
      fence.classList.toggle('is-hot', i === 5);
      layers.forEach((dt, k) => dt.parentElement.classList.toggle('is-hot', k === i));
      ST.place();
    };
    layers.forEach((dt, i) => {
      const li = dt.parentElement;
      li.addEventListener('mouseenter', () => setHot(i));
      li.addEventListener('mouseleave', () => setHot(openIdx()));
      dt.addEventListener('toggle', () => setHot(dt.open ? i : openIdx()));
      dt.querySelector('summary').addEventListener('focus', () => setHot(i));
      dt.querySelector('summary').addEventListener('blur', () => setHot(openIdx()));
    });
    [...ST.plates, fence].forEach((g, i) => {
      g.addEventListener('mouseenter', () => setHot(i));
      g.addEventListener('mouseleave', () => setHot(openIdx()));
    });
  }
  // the stack opens with the scroll as the chapter arrives; the photo drops once it is fully open
  function renderStack(y) {
    const k = reduce ? 1 : clamp((y + C.vh * 0.7 - C.insideTop) / (C.vh * 0.75));
    if (Math.abs(k - ST.k) < 0.0005) return;
    ST.k = k;
    ST.gap = lerp(15, 100, ease(k));
    ST.place();
    stackSvg.classList.toggle('is-open', k > 0.8);
    if (k >= 0.999 && !ST.played) ST.drop();
  }

  /* ---------- 3. journey ---------- */
  const map = $('[data-map]');
  if (map) {
    $('[data-map-photo]').setAttribute('href', PHOTO.toDataURL('image/jpeg', 0.86));
    const cg = $('[data-map-cipher]');
    for (let j = 0; j < 21; j++) for (let i = 0; i < 13; i++) {
      const r = svg('rect', { class: 'cipher-cell', x: 52 + i * 8, y: 58 + j * 8, width: 8.6, height: 8.6, fill: cipherColor(i, j + 40) }, cg);
      r.style.transitionDelay = `${Math.round(hash(i, j, 9) * 520)}ms`;
    }
    const disk = $('[data-disk]');
    for (let r = 0; r < 3; r++) for (let c = 0; c < 11; c++) {
      svg('rect', { class: 'disk-tile' + (r === 1 && c === 6 ? ' is-new' : ''), x: 202 + c * 19, y: 548 + r * 22, width: 14, height: 17, rx: 2 }, disk);
    }

    const wires = { gp: $('.wire--gp', map) };
    $$('[data-wire]', map).forEach(w => { wires[w.dataset.wire] = w; });
    // the photo's path burns in behind it like a fuse, in the direction the data moves
    const FLOW = {};
    ['tunnel', 'ask', 'put', 'record', 'dump', 'bk1', 'bk2'].forEach(k => {
      const w = wires[k];
      if (!w) return;
      const f = w.cloneNode(false);
      f.removeAttribute('data-wire');
      f.setAttribute('class', /^(dump|bk)/.test(k) ? 'flow flow--bk' : 'flow');
      const L = w.getTotalLength();
      f.style.strokeDasharray = `${L} ${L}`;
      f.style.strokeDashoffset = L;
      w.after(f);
      FLOW[k] = { el: f, L, frac: 0 };
    });
    const setFlow = (k, frac, rev, animate) => {
      const F = FLOW[k];
      if (!F) return;
      F.el.style.transition = animate ? '' : 'none';
      F.el.style.strokeDashoffset = (rev ? -1 : 1) * F.L * (1 - frac);
      F.frac = frac;
    };
    const nodes = {};
    $$('[data-node]', map).forEach(n => { nodes[n.dataset.node] = n; });
    const pk = {};
    $$('[data-pk]', map).forEach(n => { pk[n.dataset.pk] = n; });
    const jumps = $$('[data-jump]');
    const steps = $$('[data-step]');

    const LIGHTS = [
      ['phone', 'gp', 'w:gp'],
      ['phone', 'w:tunnel'],
      ['museum', 'w:ask', 'w:tunnel'],
      ['vgw', 'disk', 'w:put', 'w:tunnel'],
      ['museum', 'pg', 'w:record', 'w:ask', 'w:tunnel'],
      ['realme', 'drive', 'gp', 'clock', 'bk:pg', 'w:dump', 'w:bk1', 'w:bk2', 'w:gp']
    ];
    // destinations wait for the packet: they light when it lands, not when the stage starts
    const ARRIVE = { 3: ['vgw', 'disk'], 4: ['pg'], 5: ['realme', 'drive'] };
    const hit = k => {
      const n = nodes[k];
      if (!n) return;
      n.classList.add('is-on');
      n.classList.remove('is-hit'); void n.getBBox(); n.classList.add('is-hit');
    };
    const applyLights = (s, fused, late) => {
      const set = new Set(LIGHTS[s]);
      if (late) late.forEach(k => set.delete(k));
      Object.keys(FLOW).forEach(k => {
        const on = set.has('w:' + k);
        if (fused && fused.has(k)) setFlow(k, 0, false, false);
        else if (on && FLOW[k].frac < 1) {
          setFlow(k, 0, false, false);
          void FLOW[k].el.getBoundingClientRect();
          setFlow(k, 1, false, true);
        } else if (!on && FLOW[k].frac > 0) setFlow(k, 0, false, true);
      });
      Object.entries(nodes).forEach(([k, n]) => {
        n.classList.toggle('is-on', set.has(k));
        n.classList.toggle('is-bk', set.has('bk:' + k));
      });
      Object.entries(wires).forEach(([k, w]) => w.classList.toggle('is-on', set.has('w:' + k)));
      jumps.forEach((a, k) => { a.classList.toggle('is-on', k === s); a.classList.toggle('is-bk', k === s && s === 5); });
      steps.forEach((st, k) => st.classList.toggle('is-on', k === s));
    };

    let cur = -1, run = 0;
    function travel(p, segs, id, label, onPart) {
      return new Promise(res => {
        if (label) p.querySelector('text').textContent = label;
        const parts = segs.map(sg => {
          if (typeof sg[0] === 'number') {
            const [x1, y1, x2, y2] = sg;
            return { len: Math.hypot(x2 - x1, y2 - y1), at: k => [x1 + (x2 - x1) * k, y1 + (y2 - y1) * k] };
          }
          const path = wires[sg[0]], rev = !!sg[1], L = path.getTotalLength();
          return { key: sg[0], rev, len: L, at: k => { const pt = path.getPointAtLength(L * (rev ? 1 - k : k)); return [pt.x, pt.y]; } };
        });
        const total = parts.reduce((s, q) => s + q.len, 0);
        const dur = clamp(total / 0.34, 700, 2100);
        let t0, seen = -1;
        p.style.opacity = '1';
        const step = now => {
          if (run !== id) { p.style.opacity = '0'; res(false); return; }
          if (t0 === undefined) t0 = now;
          const k = clamp((now - t0) / dur);
          let dist = ease(k) * total, i = 0;
          while (i < parts.length - 1 && dist > parts[i].len) { dist -= parts[i].len; i++; }
          if (i !== seen) { seen = i; if (onPart) onPart(i); }
          const here = clamp(dist / parts[i].len);
          const [x, y] = parts[i].at(here);
          parts.forEach((q, n) => { if (q.key) setFlow(q.key, n < i ? 1 : n === i ? here : 0, q.rev, false); });
          p.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
          if (k < 1) requestAnimationFrame(step);
          else { setTimeout(() => { if (run === id) p.style.opacity = '0'; }, 280); res(true); }
        };
        requestAnimationFrame(step);
      });
    }
    function go(s) {
      if (s === cur) return;
      cur = s;
      const id = ++run;
      Object.values(pk).forEach(p => { p.style.opacity = '0'; });
      const FUSED = { 2: ['ask', 'tunnel'], 3: ['tunnel', 'put'], 4: ['tunnel', 'ask', 'record'] };
      applyLights(s, reduce ? null : new Set(FUSED[s] || []), reduce ? null : ARRIVE[s]);
      camera(s);
      map.classList.toggle('s-tunnel', s === 1);
      map.classList.toggle('s-night', s === 5);
      map.classList.toggle('s-stored', s > 3 || (s === 3 && reduce));
      map.classList.toggle('s-recorded', s > 4 || (s === 4 && reduce));
      if (s === 0 && !reduce) {
        map.classList.remove('s-locked');
        setTimeout(() => { if (run === id) map.classList.add('s-locked'); }, 650);
      } else map.classList.add('s-locked');
      if (reduce) return;
      if (s === 2) travel(pk.ask, [['ask', 1], ['tunnel', 1]], id, 'URL');
      if (s === 3) travel(pk.tile, [['tunnel'], ['put'], [188, 474, 323, 578]], id, '', i => { if (i === 2) hit('vgw'); })
        .then(ok => { if (ok) { hit('disk'); map.classList.add('s-stored'); } });
      if (s === 4) travel(pk.ask, [['tunnel'], ['ask'], [244, 372, 300, 401], ['record']], id, 'done')
        .then(ok => { if (ok) { hit('pg'); map.classList.add('s-recorded'); } });
      // the dump leaves Postgres first; only outside the itel does it split in two
      if (s === 5) travel(pk.dump, [['dump']], id).then(ok => {
        if (!ok) return;
        const land = k => ok2 => { if (ok2) hit(k); };
        travel(pk.bk1, [['bk1']], id).then(land('realme'));
        travel(pk.bk2, [['bk2']], id).then(land('drive'));
      });
    }
    const frameEl = $('[data-map-frame]');
    const jumpNav = $('.jump');
    const FRAMES = [[170, 150, 340], [330, 300, 520], [262, 380, 300], [305, 520, 320], [318, 420, 300], [300, 640, 560]];
    const small = matchMedia('(max-width: 860px)');
    function camera(s) {
      if (!small.matches || !frameEl) { map.style.transform = ''; return; }
      const [cx, cy, w] = FRAMES[Math.max(0, s)];
      const W = frameEl.clientWidth, H = frameEl.clientHeight, k0 = W / 600, sc = 600 / w;
      const vbH = H / (k0 * sc);
      const x0 = clamp(cx - w / 2, 0, 600 - w), y0 = clamp(cy - vbH / 2, 0, Math.max(0, 760 - vbH));
      map.style.transform = `translate3d(${(-x0 * k0 * sc).toFixed(1)}px, ${(-y0 * k0 * sc).toFixed(1)}px, 0) scale(${sc.toFixed(3)})`;
      const a = jumps[Math.max(0, s)];
      if (jumpNav && a) jumpNav.scrollTo({ left: a.offsetLeft - (jumpNav.clientWidth - a.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' });
    }
    if (small.addEventListener) small.addEventListener('change', () => camera(cur));
    addEventListener('resize', () => camera(cur));
    applyLights(0);
    camera(0);
    steps.forEach(st => st.classList.remove('is-on'));

    const narrow = matchMedia('(max-width: 860px)').matches;
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) go(+en.target.dataset.step); }),
        { rootMargin: narrow ? '-60% 0px -28% 0px' : '-45% 0px -45% 0px' });
      steps.forEach(st => io.observe(st));
    } else go(0);

    jumps.forEach(a => a.addEventListener('click', e => {
      const st = steps[+a.dataset.jump];
      if (!st) return;
      e.preventDefault();
      const line = matchMedia('(max-width: 860px)').matches ? 0.58 : 0.38;
      glide(absTop(st) - innerHeight * line, st);
    }));
  }

  /* ---------- 4. the week ---------- */
  const week = $('[data-week]');
  const W = {};
  if (week) {
    W.events = $$('[data-at]', week);
    W.hours = W.events.map(e => parseFloat(e.dataset.at));
    W.hourEl = $('[data-hour]', week);
    W.whenEl = $('[data-when]', week);
    W.state = { itel: $('[data-state="itel"]', week), realme: $('[data-state="realme"]', week) };
    W.traces = $$('[data-trace]', week);
    W.lanes = $('[data-lanes]', week);
    W.track = $('.lane__track', week);
    W.playhead = $('[data-playhead]', week);
    W.hb = { itel: $('[data-hb="itel"]', week), realme: $('[data-hb="realme"]', week) };
    W.cut = false;
    W.last = -1;
    const X = h => h * 10;
    const CUTS = [[15.32, 21.62], [76.58, 77.55]];
    const DEAD = [93.57, 96.57];
    const rect = (g, cls, h0, h1, y, hh) => svg('rect', { class: cls, x: X(h0).toFixed(1), y, width: Math.max(1.5, X(h1 - h0)).toFixed(1), height: hh }, g);
    W.traces.forEach(s => {
      CUTS.forEach(([a, b]) => rect(s, 't-cut', a, b, 0, 48));
      if (s.dataset.trace === 'itel') {
        [[0, 15.32], [21.62, 76.58], [77.55, 168]].forEach(([a, b]) => rect(s, 't-ok', a, b, 16, 16));
        CUTS.forEach(([a, b]) => rect(s, 't-bat', a, b, 16, 16));
      } else {
        [[0, 15.32], [21.62, 76.58], [77.55, DEAD[0]], [DEAD[1], 168]].forEach(([a, b]) => rect(s, 't-ok', a, b, 16, 16));
        for (let k = 0; k <= 20; k++) { const h = 15.32 + (k / 20) * 6.3 + (hash(k, 3, 4) - 0.5) * 0.12; rect(s, 't-sleep', h, h + 0.22, 16, 16); }
        [76.7, 77.2].forEach(h => rect(s, 't-sleep', h, h + 0.22, 16, 16));
        rect(s, 't-dead', DEAD[0], DEAD[1], 21, 6);
      }
    });
  }
  const START = Date.UTC(2026, 11, 7, 8, 16); // 14:16 at UTC+6
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const inCut = h => (h >= 15.3 && h < 21.62) || (h >= 76.55 && h < 77.55);
  function renderWeek(y) {
    if (y + C.vh < C.weekTop || y > C.weekBottom) return;
    const line = y + C.vh * 0.7, c = C.centers, H = W.hours;
    let h;
    if (line <= c[0]) h = H[0];
    else if (line >= c[c.length - 1]) h = H[H.length - 1];
    else {
      let k = 0;
      while (k < c.length - 2 && line > c[k + 1]) k++;
      h = lerp(H[k], H[k + 1], clamp((line - c[k]) / (c[k + 1] - c[k])));
    }
    h = clamp(h, 0, 168);
    if (Math.abs(h - W.last) < 0.01) return;
    W.last = h;
    W.hourEl.textContent = h.toFixed(1);
    const mins = Math.round(h * 60) + (h >= 168 ? 2 : 0);
    const dt = new Date(START + mins * 60000 + 6 * 3600000);
    W.whenEl.textContent = `${DAYS[dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}, ${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}`;
    const clip = `inset(0 ${((1 - h / 168) * 100).toFixed(2)}% 0 0)`;
    W.traces.forEach(s => { s.style.clipPath = clip; });
    W.playhead.style.transform = `translateX(${(C.trackLeft + C.trackW * (h / 168)).toFixed(1)}px)`;
    let it = 'logging every minute', itc = '';
    if (inCut(h)) { it = 'power cut, still logging on battery'; itc = 'is-bat'; }
    if (h >= 167.95) it = 'passed: no gap over 3 minutes';
    let rm = 'logging every minute', rmc = '';
    if (inCut(h)) { rm = 'power cut, asleep'; rmc = 'is-bat'; }
    if (h >= 93.54 && h < 96.57) { rm = 'killed on the charger'; rmc = 'is-dead'; }
    if (h >= 96.57) rm = 'rebooted by hand, logging';
    if (h >= 167.95) { rm = 'failed: killed while plugged in'; rmc = 'is-dead'; }
    const cut = inCut(h);
    week.classList.toggle('is-dark', cut); // the house loses power, and so does the page
    if (cut !== W.cut) {
      W.cut = cut;
      if (cut && !reduce) { week.classList.remove('is-dip'); void week.offsetWidth; week.classList.add('is-dip'); }
    }
    W.hb.itel.className = 'hb' + (cut ? ' is-bat' : '');
    W.hb.realme.className = 'hb' + (rmc === 'is-dead' ? ' is-dead' : cut ? ' is-sleep' : '');
    W.state.itel.textContent = it; W.state.itel.className = 'lane__state ' + itc;
    W.state.realme.textContent = rm; W.state.realme.className = 'lane__state ' + rmc;
    let best = 0, bd = Infinity;
    c.forEach((cc, k) => { const dd = Math.abs(cc - line); if (dd < bd) { bd = dd; best = k; } });
    W.events.forEach((e, k) => e.classList.toggle('is-on', k === best));
  }

  /* ---------- 5. battles: tabs with a one-shot before/after ---------- */
  const tabs = $$('.case-tab');
  if (tabs.length) {
    const panels = tabs.map(t => d.getElementById(t.getAttribute('aria-controls')));
    const row = (viz, key, build, cls = '') => {
      const r = d.createElement('div');
      r.className = 'viz__row';
      r.innerHTML = `<span class="viz__k">${key}</span><div class="viz__track ${cls}"><div class="viz__reveal"></div></div>`;
      build($('.viz__reveal', r));
      viz.appendChild(r);
    };
    const cap = (viz, text) => {
      const p = d.createElement('p');
      p.className = 'viz__cap';
      p.textContent = text;
      viz.appendChild(p);
    };
    const ranges = s => (s || '').split(',').filter(Boolean).map(r => r.split('-').map(Number));
    $$('.viz').forEach(viz => {
      const kind = viz.dataset.viz;
      if (kind === 'trace') {
        cap(viz, viz.dataset.gapNote);
        const draw = segs => host => {
          const s = svg('svg', { viewBox: '0 0 100 44', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, host);
          svg('rect', { class: 'v-bad', x: 0, y: 21, width: 100, height: 2 }, s);
          segs.forEach(([a, b]) => svg('rect', { class: 'v-ok', x: a, y: 10, width: b - a, height: 24 }, s));
        };
        row(viz, 'before', draw(ranges(viz.dataset.before)));
        row(viz, 'after', draw(ranges(viz.dataset.after)));
      } else if (kind === 'dots') {
        const n = +viz.dataset.count, cols = n > 30 ? 26 : 30, rows = Math.ceil(n / cols);
        cap(viz, `${viz.dataset.gapNote}: HTTP ${viz.dataset.code}`);
        const draw = cls => host => {
          const s = svg('svg', { viewBox: `0 0 ${cols * 10} ${rows * 10}`, preserveAspectRatio: 'xMinYMin meet', 'aria-hidden': 'true' }, host);
          for (let k = 0; k < n; k++) svg('rect', { class: cls, x: (k % cols) * 10, y: Math.floor(k / cols) * 10, width: 7, height: 7, rx: 1.5 }, s);
        };
        row(viz, 'before', draw('v-bad'), 'viz__track--dots');
        row(viz, 'after', draw('v-ok'), 'viz__track--dots');
      } else if (kind === 'seats') {
        cap(viz, 'each square is one connection slot');
        const draw = before => host => {
          const s = svg('svg', { viewBox: '0 0 340 10', preserveAspectRatio: 'xMinYMin meet', 'aria-hidden': 'true' }, host);
          const seat = (k, cls) => svg('rect', { class: cls, x: k * 10, y: 0, width: 7, height: 7, rx: 1.5 }, s);
          if (before) {
            for (let k = 0; k < 20; k++) seat(k, k < 17 ? 'v-ok' : 'v-res');
            seat(21, 'v-bad');
          } else {
            for (let k = 0; k < 30; k++) seat(k, k < 9 ? 'v-ok' : k === 9 ? 'v-me' : 'v-dim');
          }
        };
        row(viz, '20 slots', draw(true), 'viz__track--dots');
        row(viz, '30 slots', draw(false), 'viz__track--dots');
        const lg = d.createElement('p');
        lg.className = 'viz__legend';
        lg.innerHTML = '<span><i class="sw sw--ok"></i>museum</span><span><i class="sw sw--res"></i>kept for superusers</span><span><i class="sw sw--bad"></i>me, refused</span><span><i class="sw sw--me"></i>me, let in</span>';
        viz.appendChild(lg);
      }
    });
    const play = v => {
      if (!v || reduce) return;
      v.classList.remove('is-playing');
      void v.offsetWidth;
      v.classList.add('is-playing');
    };
    const tabList = $('[data-tabs]'), ind = d.createElement('i');
    ind.className = 'cases__ind'; ind.setAttribute('aria-hidden', 'true');
    tabList.appendChild(ind); tabList.classList.add('has-ind');
    let cur = 0;
    const spot = i => `translate(${tabs[i].offsetLeft}px, ${tabs[i].offsetTop + tabs[i].offsetHeight / 2}px) scale(1.2)`;
    const moveInd = (i, instant) => {
      const from = getComputedStyle(ind).transform, to = spot(i);
      ind.getAnimations().forEach(a => a.cancel());
      ind.style.transform = to;
      if (instant || reduce || from === 'none') return;
      // it drops to the new problem, stretching on the way like a bead of light
      const a = tabs[cur], b = tabs[i];
      const mid = `translate(${(a.offsetLeft + b.offsetLeft) / 2}px, ${(a.offsetTop + a.offsetHeight / 2 + b.offsetTop + b.offsetHeight / 2) / 2}px) scale(0.75, 3.2)`;
      ind.animate([{ transform: from }, { transform: mid, offset: 0.5 }, { transform: to }], { duration: 480, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' });
    };
    const enter = p => { p.classList.remove('is-in'); void p.offsetWidth; p.classList.add('is-in'); };
    moveInd(0, true);
    addEventListener('resize', () => moveInd(cur, true));
    const select = (i, focus) => {
      tabs.forEach((t, k) => {
        const on = k === i;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        panels[k].hidden = !on;
      });
      if (focus) tabs[i].focus();
      if (i !== cur) { moveInd(i); enter(panels[i]); }
      cur = i;
      play($('.viz', panels[i]));
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(i));
      t.addEventListener('keydown', e => {
        const n = tabs.length;
        let j = null;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') j = (i + 1) % n;
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') j = (i - 1 + n) % n;
        else if (e.key === 'Home') j = 0;
        else if (e.key === 'End') j = n - 1;
        if (j !== null) { e.preventDefault(); select(j, true); }
      });
    });
    once([$('[data-battles]')], () => { play($('.viz', panels[cur])); enter(panels[cur]); moveInd(cur, true); }, 0.25);
  }

  /* ---------- 6. the pool: today versus the plan, and the proposed placement rule run in the browser ---------- */
  const poolEl = $('[data-pool]');
  if (poolEl) {
    const opts = $$('[data-pool-set]', poolEl), views = $$('[data-pool-view]', poolEl), texts = $$('[data-pool-text]', poolEl);
    const sw = $('.pool__switch', poolEl), hi = d.createElement('div');
    hi.className = 'pool__hi'; hi.setAttribute('aria-hidden', 'true');
    opts.forEach(o => { const t = d.createElement('span'); t.textContent = o.textContent; hi.appendChild(t); });
    sw.appendChild(hi); sw.classList.add('has-hi');
    const placeHi = instant => {
      const b = opts.find(o => o.getAttribute('aria-pressed') === 'true');
      const L = b.offsetLeft - 4, R = sw.clientWidth - 8 - (L + b.offsetWidth);
      if (instant) hi.style.transition = 'none';
      hi.style.clipPath = `inset(0 ${R}px 0 ${L}px round 999px)`;
      if (instant) { void hi.offsetWidth; hi.style.transition = ''; }
    };
    placeHi(true);
    addEventListener('resize', () => placeHi(true));
    opts.forEach(b => b.addEventListener('click', () => {
      const s = b.dataset.poolSet;
      opts.forEach(o => o.setAttribute('aria-pressed', String(o === b)));
      placeHi(false);
      if (s === 'today') { const w = $('.where', poolEl); w.classList.remove('is-in'); void w.offsetWidth; w.classList.add('is-in'); }
      if (s === 'plan' && !reduce) requestAnimationFrame(() => {
        // the bars fill from empty each time the plan opens, so the split reads as a measurement
        nodes.forEach(n => { const i = $('.pn__fill', n.el); i.style.transition = 'none'; i.style.transform = 'translateY(100%)'; });
        void list.offsetWidth;
        nodes.forEach(n => { $('.pn__fill', n.el).style.transition = ''; sizeBar(n); });
      });
      views.forEach(v => {
        const on = v.dataset.poolView === s;
        if (on && v.hidden) { v.hidden = false; v.classList.remove('is-in'); void v.offsetWidth; v.classList.add('is-in'); }
        else if (!on) v.hidden = true;
      });
      texts.forEach(p => { p.hidden = p.dataset.poolText !== s; });
    }));

    // design doc §5.3: under 1 MiB stays on the gateway; otherwise random, weighted by usable space
    const list = $('[data-node-list]', poolEl), wrap = $('[data-nodes]', poolEl);
    const addBtn = $('[data-pool-add]', poolEl), sendBtn = $('[data-pool-send]', poolEl), log = $('[data-pool-log]', poolEl);
    const FULL = 32; // GB at a full phone
    const TILES = 40; // squares a screen shows before it stops adding more
    const EXAMPLES = [{ name: 'old phone', gb: 12 }, { name: 'another', gb: 8 }];
    const nodes = $$('.pn', list).map((el, k) => ({ el, gb: +el.dataset.gb, name: $('.pn__name', el).firstChild.textContent.trim(), n: 0, gateway: k === 0 }));
    let added = 0, sent = 0;
    const say = html => { log.innerHTML = html; log.classList.remove('is-new'); void log.offsetWidth; log.classList.add('is-new'); };
    const sizeBar = node => { $('.pn__fill', node.el).style.transform = `translateY(${((1 - node.gb / FULL) * 100).toFixed(1)}%)`; };
    const chances = () => {
      const total = nodes.reduce((a, n) => a + n.gb, 0);
      nodes.forEach(n => { n.p = n.gb / total; $('[data-p]', n.el).textContent = `${Math.round(n.p * 100)}%`; });
    };
    const tally = n => { $('[data-count]', n.el).textContent = n.n ? `${n.n} photo${n.n > 1 ? 's' : ''}` : (n.gateway ? 'gateway' : n.example ? 'example' : '\u00a0'); };
    nodes.forEach(sizeBar);
    chances();

    addBtn.addEventListener('click', () => {
      if (added === EXAMPLES.length) {
        nodes.splice(2).forEach(n => n.el.remove());
        added = 0;
        setLabel(addBtn, 'Add an old phone');
        chances();
        say('Back to the two phones I actually have.');
        return;
      }
      const eg = EXAMPLES[added++];
      const el = d.createElement('li');
      el.className = 'pn pn--eg' + (reduce ? '' : ' is-new');
      el.innerHTML = `<span class="pn__ph" aria-hidden="true"><span class="pn__scr"><i class="pn__fill"></i><span class="pn__tiles"></span></span></span><span class="pn__name">${eg.name}<small data-count>example</small></span><span class="pn__gb">${eg.gb} GB</span><span class="pn__p" data-p></span>`;
      list.appendChild(el);
      const node = { el, gb: eg.gb, name: eg.name, n: 0, example: true };
      nodes.push(node);
      requestAnimationFrame(() => requestAnimationFrame(() => sizeBar(node)));
      chances();
      say(`An example phone with <b>${eg.gb} GB</b> joins. The itel's chance drops to ${Math.round(nodes[0].p * 100)}%; nothing already stored moves.`);
      if (added === EXAMPLES.length) setLabel(addBtn, 'Remove the examples');
    });

    const flash = (node, cls) => { node.el.classList.remove('is-hit', 'is-thumb'); void node.el.offsetWidth; node.el.classList.add('is-hit'); if (cls) node.el.classList.add(cls); };
    // a photo leaves the Send button, rises over the phone it was given and drops onto its screen
    const fly = (node, small, delay) => {
      const tiles = $('.pn__tiles', node.el);
      let tile = null;
      if (!small && tiles.children.length < TILES) { tile = d.createElement('b'); tiles.appendChild(tile); }
      const land = () => { if (tile) tile.className = 'is-in'; flash(node, small && 'is-thumb'); };
      if (reduce || !wrap.animate) { if (tile) tile.className = ''; flash(node, small && 'is-thumb'); return; }
      if (tile) tile.className = 'is-wait';
      const box = wrap.getBoundingClientRect(), btn = sendBtn.getBoundingClientRect(), scr = $('.pn__scr', node.el).getBoundingClientRect();
      const sz = small ? 5 : 7;
      const x0 = btn.left + btn.width / 2 - box.left - sz / 2, y0 = btn.top - box.top;
      const t = tile ? tile.getBoundingClientRect() : { left: scr.left + scr.width / 2 - sz / 2, top: scr.top + scr.height * 0.16 };
      const x1 = t.left - box.left, y1 = t.top - box.top, yTop = scr.top - box.top - 34;
      const p = d.createElement('i');
      p.className = 'pkt' + (small ? ' pkt--thumb' : '');
      wrap.appendChild(p);
      const a = p.animate([
        { transform: `translate(${x0}px, ${y0}px)`, opacity: 0, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        { transform: `translate(${x0}px, ${y0 - 14}px)`, opacity: 1, offset: 0.14, easing: 'cubic-bezier(0.45, 0, 0.55, 1)' },
        { transform: `translate(${x1}px, ${yTop}px)`, opacity: 1, offset: 0.62, easing: 'cubic-bezier(0.55, 0, 0.75, 0.2)' },
        { transform: `translate(${x1}px, ${y1}px)`, opacity: 1 }
      ], { duration: 900, delay, fill: 'backwards' });
      a.onfinish = () => { p.remove(); land(); };
    };

    sendBtn.addEventListener('click', () => {
      sent++;
      const mb = (2 + Math.random() * 4).toFixed(1);
      let r = Math.random(), pick = nodes[nodes.length - 1];
      for (const n of nodes) { if ((r -= n.p) < 0) { pick = n; break; } }
      pick.n++;
      fly(nodes[0], true, 0);
      fly(pick, false, 90);
      setTimeout(() => nodes.forEach(tally), reduce ? 0 : 1000);
      say(`Photo ${sent}, ${mb} MB: <b>${pick.name}</b>, a ${Math.round(pick.p * 100)}% chance. Its thumbnail stays on the itel.`);
    });
  }

  /* ---------- close: the camera pulls back from the photo until it is one tile in 2,208 ---------- */
  const field = $('[data-field]');
  const CL = { last: -1, lastE: -1 };
  if (field) {
    const fx = field.getContext('2d'), COLS = 69, ROWS = 32, CELL = 20, GAP = 3, LIT = 15 * 69 + 44;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const lit = r * COLS + c === LIT;
      const v = 17 + Math.floor(hash(c, r + 200, 11) * 30);
      fx.fillStyle = lit ? '#6cd3ff' : `rgb(${v},${v + 2},${v + 4})`;
      fx.fillRect(c * CELL, r * CELL, CELL - GAP, CELL - GAP);
    }
    CL.close = $('[data-close]');
    CL.pin = $('[data-close-pin]');
    CL.zoom = $('[data-close-zoom]');
    CL.photo = $('[data-close-photo]');
    CL.pctx = CL.photo.getContext('2d');
    // the same dusk sea from the top of the page, cropped square to sit in a tile
    CL.sq = d.createElement('canvas');
    CL.sq.width = CL.sq.height = 540;
    CL.sq.getContext('2d').drawImage(PHOTO, 0, 45, 270, 270, 0, 0, 540, 540);
    CL.tile = { x: (LIT % COLS) * CELL, y: Math.floor(LIT / COLS) * CELL, s: CELL - GAP, W: COLS * CELL };
  }
  function measureClose() {
    C.closeTop = absTop(CL.pin);
    C.closeH = CL.pin.offsetHeight;
    CL.zoom.style.transform = 'none'; // measure the box at rest, not mid-zoom
    const z = CL.zoom.getBoundingClientRect(), stage = CL.zoom.closest('.close__stage').getBoundingClientRect();
    const k = z.width / CL.tile.W; // canvas px -> css px
    CL.k = k;
    CL.td = CL.tile.s * k; // the lit tile's size on screen
    CL.ox = (CL.tile.x + CL.tile.s / 2) * k; // its centre inside the zoom box
    CL.oy = (CL.tile.y + CL.tile.s / 2) * k;
    CL.dx = stage.width / 2 - (z.left - stage.left + CL.ox);
    CL.dy = stage.height * 0.46 - (z.top - stage.top + CL.oy);
    CL.zmax = Math.min(stage.height * 0.6, stage.width * 0.74) / CL.td;
    const bleed = 0.8; // canvas px of overlap, so the lit tile never peeks out at full zoom
    CL.photo.style.transform = `translate(${(CL.tile.x - bleed) * k}px, ${(CL.tile.y - bleed) * k}px) scale(${(CL.tile.s + bleed * 2) * k / 540})`;
    CL.zoom.style.transformOrigin = `${CL.ox}px ${CL.oy}px`;
    CL.last = -1;
  }
  function renderClose(y) {
    if (y + C.vh < C.closeTop || y > C.closeTop + C.closeH) return;
    const q = reduce ? 1 : clamp((y - C.closeTop) / Math.max(1, C.closeH - C.vh));
    if (Math.abs(q - CL.last) < 0.0005) return;
    CL.last = q;
    const z = clamp((q - 0.06) / 0.78), m = ease(z);
    const Z = Math.exp(Math.log(CL.zmax) * (1 - m)); // zoom in log space, so the pull-back feels even
    CL.zoom.style.transform = `translate(${(CL.dx * (1 - m)).toFixed(1)}px, ${(CL.dy * (1 - m)).toFixed(1)}px) scale(${Z.toFixed(4)})`;
    const e = Math.round(clamp((q - 0.12) / 0.42) * 48) / 48; // the photo locks itself as it shrinks
    if (e !== CL.lastE) { drawCipher(CL.pctx, CL.sq, e); CL.lastE = e; }
    CL.photo.style.opacity = 1 - clamp((q - 0.52) / 0.14); // and becomes the lit tile underneath
    CL.close.classList.toggle('is-out', q > 0.82);
  }

  /* ---------- the signal rail: one thin line from chapter 01 to 06, bronze while the backup runs ---------- */
  const rail = $('[data-rail]');
  const R = { chapters: $$('main > .ch').filter(c => $('.ch__id span', c)), on: false, bk: false };
  if (rail) {
    R.fill = $('.rail__fill', rail);
    R.ticks = R.chapters.map(() => { const b = d.createElement('b'); rail.appendChild(b); return b; });
  }
  function measureRail() {
    if (!rail || !R.chapters.length) return;
    const last = R.chapters[R.chapters.length - 1];
    C.railA = absTop(R.chapters[0]);
    C.railB = absTop(last) + last.offsetHeight;
    C.jTop = absTop($('#journey'));
    C.jBot = C.jTop + $('#journey').offsetHeight;
    R.ticks.forEach((b, k) => { b.style.top = `${(((absTop(R.chapters[k]) - C.railA) / (C.railB - C.railA)) * 100).toFixed(2)}%`; });
  }
  function renderRail(y) {
    if (!rail) return;
    const mid = y + C.vh * 0.5;
    const on = mid > C.railA && mid < C.railB;
    if (on !== R.on) { R.on = on; rail.classList.toggle('is-on', on); }
    const p = clamp((mid - C.railA) / (C.railB - C.railA));
    R.fill.style.transform = `scaleY(${p.toFixed(4)})`;
    const bk = mid > C.jTop && mid < C.jBot && map && map.classList.contains('s-night');
    if (bk !== R.bk) { R.bk = bk; rail.classList.toggle('is-bk', bk); }
    R.ticks.forEach((b, k) => b.classList.toggle('is-past', mid >= absTopCache(k)));
  }
  const tickTops = [];
  const absTopCache = k => tickTops[k];

  /* ---------- layout cache and the scroll loop ---------- */
  const C = { vh: innerHeight, insideTop: 0, closeTop: 0, closeH: 1, dw: 200, openTop: 0, openH: 1, solidAt: 40, weekTop: 0, weekBottom: 0, centers: [], trackLeft: 0, trackW: 1 };
  function measure() {
    C.vh = innerHeight;
    if (open) {
      C.openTop = absTop(open);
      C.openH = open.offsetHeight;
      C.dw = O.itel.offsetWidth;
      C.solidAt = C.openTop + C.openH - C.vh - 8;
    }
    if (field) measureClose();
    if (stackSvg) { C.insideTop = absTop($('#inside')); ST.k = -1; }
    measureRail();
    measureNav();
    R.chapters.forEach((c, k) => { tickTops[k] = absTop(c); });
    if (week) {
      C.weekTop = absTop(week);
      C.weekBottom = C.weekTop + week.offsetHeight;
      C.centers = W.events.map(e => absTop(e) + e.offsetHeight / 2);
      const tr = W.track.getBoundingClientRect(), lr = W.lanes.getBoundingClientRect();
      C.trackLeft = tr.left - lr.left;
      C.trackW = tr.width;
      // each lane's heartbeat sits on its own trace, riding the playhead
      const ph = W.playhead.offsetTop;
      $$('.lane__track', week).forEach((t, k) => {
        const dot = k ? W.hb.realme : W.hb.itel;
        dot.style.top = `${t.offsetTop + t.offsetHeight / 2 - ph}px`;
      });
      W.last = -1;
    }
  }
  let ticking = false;
  function frame() {
    ticking = false;
    const y = scrollY;
    if (open && y < C.openTop + C.openH) renderOpen(openP());
    if (stackSvg) renderStack(y);
    if (field) renderClose(y);
    if (week) renderWeek(y);
    renderRail(y);
    renderNav(y);
    if (bar) bar.classList.toggle('is-solid', y > C.solidAt);
  }
  const request = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
  addEventListener('scroll', request, { passive: true });
  let rz;
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { measure(); request(); }, 120); });
  // opened details and added pool rows move everything below them: re-measure when the page changes height
  if ('ResizeObserver' in window) new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { measure(); request(); }, 150); }).observe($('main'));
  addEventListener('load', () => { measure(); request(); });
  if (d.fonts && d.fonts.ready) d.fonts.ready.then(() => { measure(); request(); });
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', e => { reduce = e.matches; request(); });
  measure();
  frame();
  coldOpen();
})();

// drawercloud site: menu, hero replay and drag, reveal-on-scroll, the journey cable,
// and two pinned scenes that play as you scroll (one photo; the 168-hour week).
(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

  // ---------- menu (small screens) ----------
  const nav = $('.nav');
  const toggle = $('.menu-toggle');
  if (nav && toggle) {
    const setOpen = (open) => {
      nav.dataset.open = String(open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = open ? 'Close' : 'Menu';
      document.body.style.overflow = open ? 'hidden' : '';
    };
    toggle.addEventListener('click', () => setOpen(nav.dataset.open !== 'true'));
    $$('.nav__links a', nav).forEach((a) => a.addEventListener('click', () => setOpen(false)));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.dataset.open === 'true') { setOpen(false); toggle.focus(); } });
  }

  // ---------- hero: the itel replays the 8 December power cut ----------
  // Only the real points from the build log: the cut began at 05:35 on 100% and ended at 11:53 on 86%.
  // The hours between are summed up, not invented.
  const replay = [
    ['05:33', '100%', 'AC'], ['05:34', '100%', 'AC'], ['05:35', '100%', 'BAT'],
    ['skip', 'a line every minute'], ['skip', '378 minutes on battery'],
    ['11:52', '86%', 'BAT'], ['11:53', '86%', 'AC'],
  ];
  const list = $('[data-replay]');
  const batt = $('[data-batt]');
  const replayBtn = $('[data-replay-btn]');
  let timer = null;
  const lineEl = ([t, b, p]) => {
    const li = document.createElement('li');
    if (t === 'skip') { li.textContent = `  ⋮ ${b}`; li.className = 'skip'; return li; }
    li.textContent = `${t} ${b.padStart(4, ' ')} ${p}`;
    if (p === 'BAT') li.className = 'bat';
    return li;
  };
  const finish = () => {
    const done = document.createElement('li');
    done.className = 'done';
    done.textContent = '6 h 18 min on battery, 0 gaps';
    list.append(done);
    if (replayBtn) replayBtn.hidden = false;
  };
  const runReplay = () => {
    if (!list) return;
    clearInterval(timer);
    list.replaceChildren();
    if (replayBtn) replayBtn.hidden = true;
    if (reduceMotion) {
      replay.forEach((r) => list.append(lineEl(r)));
      if (batt) batt.textContent = '86%';
      finish();
      return;
    }
    let i = 0;
    timer = setInterval(() => {
      const row = replay[i];
      list.append(lineEl(row));
      while (list.children.length > 7) list.firstElementChild.remove();
      if (batt && row[0] !== 'skip') batt.textContent = row[1];
      i += 1;
      if (i === replay.length) { clearInterval(timer); setTimeout(finish, 300); }
    }, 520);
  };
  if (list) {
    setTimeout(runReplay, reduceMotion ? 0 : 1600);
    replayBtn && replayBtn.addEventListener('click', runReplay);
  }

  // ---------- marquee: duplicate each track so the loop is seamless; a pause button for everyone ----------
  const marquee = $('[data-marquee]');
  if (marquee) {
    $$('.marquee__row', marquee).forEach((row) => {
      const copy = $('.marquee__track', row).cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      row.append(copy);
    });
    const btn = $('[data-marquee-toggle]', marquee);
    if (btn) btn.addEventListener('click', () => {
      const paused = marquee.classList.toggle('is-paused');
      btn.setAttribute('aria-pressed', String(paused));
      btn.textContent = paused ? 'Play' : 'Pause';
    });
  }

  // ---------- hero: drag things around the drawer ----------
  const floor = $('[data-floor]');
  if (floor) {
    $$('.thing', floor).forEach((el) => {
      let start = null;
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || start) return;
        start = { x: e.clientX, y: e.clientY, dx: parseFloat(el.style.getPropertyValue('--dx')) || 0, dy: parseFloat(el.style.getPropertyValue('--dy')) || 0, id: e.pointerId };
        el.setPointerCapture(e.pointerId);
        el.classList.add('is-dragging');
      });
      el.addEventListener('pointermove', (e) => {
        if (!start || e.pointerId !== start.id) return;
        const f = floor.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const curX = parseFloat(el.style.getPropertyValue('--dx')) || 0;
        const curY = parseFloat(el.style.getPropertyValue('--dy')) || 0;
        // keep at least a third of the thing inside the drawer
        const nx = clamp(start.dx + (e.clientX - start.x), curX - (r.left - f.left) - r.width * 0.66, curX + (f.right - r.right) + r.width * 0.66);
        const ny = clamp(start.dy + (e.clientY - start.y), curY - (r.top - f.top) - r.height * 0.5, curY + (f.bottom - r.bottom) + r.height * 0.5);
        el.style.setProperty('--dx', `${nx}px`);
        el.style.setProperty('--dy', `${ny}px`);
      });
      const end = () => { start = null; el.classList.remove('is-dragging'); };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    });
  }

  // ---------- reveal content once as it scrolls in ----------
  const reveals = $$('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-in'));
  }

  // ---------- scene 1: one photo, followed through the system ----------
  const photoScene = (() => {
    const stage = $('[data-stage]');
    if (!stage) return null;
    const q = (k) => $(`[data-el="${k}"]`, stage);
    const cards = $$('#photo .stepcard');
    const ticks = $$('#photo .ticks li');

    // a small photo, 10 x 8 tiles: a sunset over hills. Each tile turns into ciphertext.
    const COLS = 10, ROWS = 8, S = 12;
    const tilesG = $('[data-tiles]', stage);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const mix = (a, b, t) => a.map((v, k) => Math.round(v + (b[k] - v) * t));
    const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
    const tiles = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        let col;
        const hill1 = 5.2 - Math.sin((c + 1) * 0.55) * 0.9;
        const hill2 = 6.3 - Math.cos(c * 0.7) * 0.5;
        const dSun = Math.hypot(c - 6.4, r - 3.4);
        if (r >= hill2) col = [38, 47, 30];
        else if (r >= hill1) col = [72, 84, 52];
        else if (dSun < 1.3) col = [255, 226, 160];
        else {
          const t = r / 5;
          col = t < 0.5 ? mix([58, 70, 118], [214, 120, 98], t * 2) : mix([214, 120, 98], [242, 179, 61], (t - 0.5) * 2);
          if (dSun < 2.4) col = mix(col, [255, 210, 140], (2.4 - dSun) / 2.4 * 0.6);
        }
        const g = svgEl('g', { transform: `translate(${c * S} ${r * S})` });
        const base = svgEl('rect', { width: S - 1, height: S - 1, fill: '#1a140f' });
        const px = svgEl('rect', { width: S - 1, height: S - 1, fill: rgb(col) });
        const hex = svgEl('text', { x: 1, y: 8.5, class: 'tile-hex', opacity: 0 });
        hex.textContent = Math.floor(rnd() * 256).toString(16).padStart(2, '0');
        g.append(base, px, hex);
        tilesG.append(g);
        tiles.push({ px, hex, at: (c / COLS) * 0.45 + rnd() * 0.3 });
      }
    }

    // rows that appear on the itel's screen
    const rowsG = q('rows');
    const mkRow = (y, text) => { const e = svgEl('text', { class: 'row-line', y, opacity: 0 }); e.textContent = text; rowsG.append(e); return e; };
    const rowA = mkRow(0, '+ files: 1 row, 1 key');
    const rowB = mkRow(20, '+ 1 object, encrypted');
    const rowC = mkRow(40, '03:30 db.age sent');

    const wires = {};
    ['wire-up', 'wire-realme', 'wire-drive'].forEach((id) => {
      const path = $(`#${id}`, stage);
      const fill = $(`#${id}-fill`, stage);
      const len = path.getTotalLength();
      fill.style.strokeDasharray = `${len}`;
      fill.style.strokeDashoffset = `${len}`;
      wires[id] = { path, fill, len };
    });
    const setWire = (id, f) => { const w = wires[id]; w.fill.style.strokeDashoffset = `${w.len * (1 - f)}`; };
    const placeOn = (el, id, f) => {
      const w = wires[id];
      const pt = w.path.getPointAtLength(w.len * f);
      el.setAttribute('transform', `translate(${pt.x} ${pt.y})`);
    };

    const you = q('you'), itel = q('itel'), tunnel = q('tunnel'), packet = q('packet');
    const pkR = q('pk-realme'), pkD = q('pk-drive'), destR = q('realme'), destD = q('drive');
    const svc = { museum: $('[data-svc="museum"]', stage), postgres: $('[data-svc="postgres"]', stage), versitygw: $('[data-svc="versitygw"]', stage) };
    const encStatus = q('enc-status'), uploadText = q('upload-text'), clock = q('clock'), disk = q('disk');
    let lastStep = -1;

    return (p) => {
      const x = p * 5;
      const i = Math.min(4, Math.floor(x));
      const t = clamp((x - i) / 0.8);

      if (i !== lastStep) {
        cards.forEach((c, k) => c.classList.toggle('is-on', k === i));
        ticks.forEach((tk, k) => tk.classList.toggle('on', k <= i));
        lastStep = i;
      }

      // 1: encrypt
      const enc = i > 0 ? 1 : t;
      tiles.forEach((tl) => {
        const f = clamp((enc - tl.at) / 0.25);
        tl.px.setAttribute('opacity', String(1 - f));
        tl.hex.setAttribute('opacity', String(f));
      });
      encStatus.setAttribute('opacity', enc > 0.97 ? '1' : '0');
      uploadText.textContent = i === 0 ? 'back up' : i === 1 ? 'uploading' : 'backed up';
      you.classList.toggle('is-hot', i <= 1);

      // 2: through the tunnel
      setWire('wire-up', i > 1 ? 1 : i === 1 ? t : 0);
      packet.setAttribute('opacity', i === 1 && t > 0 && t < 1 ? '1' : '0');
      if (i === 1) placeOn(packet, 'wire-up', t);
      tunnel.classList.toggle('is-hot', i === 1 && t > 0.3 && t < 0.75);

      // 3 and 4: museum, Postgres, versitygw
      itel.classList.toggle('is-hot', i >= 2);
      const mOn = i > 2 || (i === 2 && t > 0.15);
      const pOn = i > 2 || (i === 2 && t > 0.55);
      const vOn = i > 3 || (i === 3 && t > 0.3);
      svc.museum.classList.toggle('is-on', mOn);
      svc.postgres.classList.toggle('is-on', pOn);
      svc.versitygw.classList.toggle('is-on', vOn);
      rowA.setAttribute('opacity', pOn ? '1' : '0');
      rowB.setAttribute('opacity', vOn ? '1' : '0');
      disk.setAttribute('width', String(60 + 10 * (i > 3 ? 1 : i === 3 ? t : 0)));

      // 5: 03:30, the backup leaves
      clock.textContent = i === 4 && t > 0.05 ? '03:30' : '14:02';
      const b = i === 4 ? clamp((t - 0.15) / 0.75) : 0;
      setWire('wire-realme', b);
      setWire('wire-drive', b);
      const moving = b > 0 && b < 1;
      pkR.setAttribute('opacity', moving ? '1' : '0');
      pkD.setAttribute('opacity', moving ? '1' : '0');
      if (moving) { placeOn(pkR, 'wire-realme', b); placeOn(pkD, 'wire-drive', b); }
      destR.classList.toggle('is-on', b >= 1);
      destD.classList.toggle('is-on', b >= 1);
      rowC.setAttribute('opacity', b >= 1 ? '1' : '0');
    };
  })();

  // ---------- scene 2: the 168-hour week ----------
  const weekScene = (() => {
    const root = $('#week');
    if (!root) return null;
    // hours since Mon 7 Dec 2026, 14:16 (+0600); the windows are from the build log
    const cuts = [[15.32, 21.62], [76.58, 77.55]];
    const kill = [93.57, 96.57];
    const overlaps = (h, [a, b]) => h + 1 > a && h < b;
    const lanes = {};
    ['itel', 'realme'].forEach((name) => {
      const wrap = $(`[data-lane="${name}"] .lane__bars`, root);
      const bars = [];
      for (let h = 0; h < 168; h++) {
        const i = document.createElement('i');
        let s = '';
        if (cuts.some((w) => overlaps(h, w))) s = name === 'itel' ? 'bat' : 'thin';
        if (name === 'realme' && overlaps(h, kill)) s = 'dead';
        if (s) i.classList.add(s);
        wrap.append(i);
        bars.push(i);
      }
      lanes[name] = bars;
    });
    const hourEl = $('[data-el="hour"]', root);
    const dateEl = $('[data-el="date"]', root);
    const events = $$('[data-events] li', root).map((li) => ({ li, at: parseFloat(li.dataset.at) }));
    const START = Date.UTC(2026, 11, 7, 14, 16);
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const fmt = (h) => {
      const d = new Date(START + h * 3600e3);
      return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} Dec, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    };
    let lastFilled = -2;

    return (p) => {
      const H = clamp((p - 0.04) / 0.9) * 168;
      const filled = H >= 168 ? 168 : Math.floor(H);
      hourEl.textContent = H >= 168 ? '168' : H.toFixed(1);
      dateEl.textContent = H >= 168 ? 'Mon 14 Dec, 14:18' : fmt(H);
      if (filled !== lastFilled) {
        Object.values(lanes).forEach((bars) => bars.forEach((b, k) => {
          b.classList.toggle('on', k < filled || (k === filled && H > 0));
          b.classList.toggle('now', k === filled && H > 0 && H < 168);
        }));
        lastFilled = filled;
      }
      let now = -1;
      events.forEach((e, k) => { if (H >= e.at - 0.01) now = k; });
      events.forEach((e, k) => {
        e.li.classList.toggle('is-past', k < now);
        e.li.classList.toggle('is-now', k === now);
      });
    };
  })();

  // ---------- scroll loop: pinned scenes and the journey cable ----------
  const scenes = [
    { el: $('#photo'), render: photoScene },
    { el: $('#week'), render: weekScene },
  ].filter((s) => s.el && s.render).map((s) => ({ ...s, bar: $('.scrolly__progress span', s.el) }));
  const journey = $('[data-journey]');
  const entries = journey ? $$('.entry', journey) : [];

  let ticking = false;
  const update = () => {
    ticking = false;
    const vh = window.innerHeight;
    scenes.forEach((s) => {
      const r = s.el.getBoundingClientRect();
      if (r.bottom < -vh || r.top > vh * 2) return;
      const span = r.height - vh;
      const p = span > 0 ? clamp(-r.top / span) : 0;
      s.render(p);
      if (s.bar) s.bar.style.setProperty('--p', p.toFixed(4));
    });
    if (journey) {
      const r = journey.getBoundingClientRect();
      const mid = vh * 0.55;
      journey.style.setProperty('--fill', clamp((mid - r.top) / r.height).toFixed(4));
      entries.forEach((en) => en.classList.toggle('is-lit', en.getBoundingClientRect().top < mid));
    }
  };
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  // draw every scene at its start state before the first scroll
  scenes.forEach((s) => s.render(0));
  update();
})();

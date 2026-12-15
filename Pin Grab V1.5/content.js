// Pin Grab: hover buttons, selection and shortcuts on Pinterest pages.
(() => {
  if (window.__pinGrab) return;
  window.__pinGrab = true;

  // Matches any Pinterest image URL and pulls out its unique hash path + file type
  const RE = /i\.pinimg\.com\/[^/]+\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]+)\.(jpe?g|png|gif|webp)/i;
  const MIN = 120; // ignore avatars and tiny icons

  let enabled = true;
  let grabCount = 20;
  let current = null; // pin image under the mouse
  let mx = 0, my = 0, raf = 0;
  const selected = new Map(); // path -> {path, ext}
  const MAX_SEL = 9; // one sheet = 9 pins (3x3), sharp enough for Claude to read
  let nextNum = 1; // sheet numbering carries on across sheets until Reset
  let copied = new Set(); // pins already sent in a sheet

  chrome.storage.sync.get({ enabled: true, grabCount: 20 }, (s) => {
    enabled = s.enabled;
    grabCount = s.grabCount;
  });
  chrome.storage.local.get({ nextNum: 1, copied: [] }, (s) => {
    nextNum = s.nextNum;
    copied = new Set(s.copied);
    syncMarks();
  });
  chrome.storage.onChanged.addListener((c) => {
    if (c.enabled) { enabled = c.enabled.newValue; if (!enabled) { setCurrent(null); clearSel(); } }
    if (c.grabCount) grabCount = c.grabCount.newValue;
    if (c.nextNum) nextNum = c.nextNum.newValue;
    if (c.copied) { copied = new Set(c.copied.newValue); syncMarks(); }
  });

  // ---------- helpers ----------
  function info(img) {
    const m = (img.currentSrc || img.src || '').match(RE) || (img.srcset || '').match(RE);
    if (!m) return null;
    return { path: m[1].toLowerCase(), ext: m[2].toLowerCase().replace('jpeg', 'jpg') };
  }
  function isPin(el) {
    if (!el || el.tagName !== 'IMG') return false;
    const r = el.getBoundingClientRect();
    return r.width >= MIN && r.height >= MIN && !!info(el);
  }
  function send(msg) {
    return new Promise((ok, fail) =>
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) return fail(new Error(chrome.runtime.lastError.message));
        if (res && res.error) return fail(new Error(res.error));
        ok(res);
      })
    );
  }
  function dataUrlToBlob(d) {
    const [head, b64] = d.split(',');
    const mime = (head.match(/:(.*?);/) || [, 'image/jpeg'])[1];
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }
  function folderName() {
    const u = new URL(location.href);
    const q = u.searchParams.get('q');
    if (q) return 'search - ' + q;
    const parts = u.pathname.split('/').filter(Boolean);
    return parts.length ? parts.join(' - ') : 'Pinterest home';
  }
  function allPins() {
    // Every loaded pin on the page, top to bottom, no duplicates
    const seen = new Set();
    return [...document.images]
      .filter(isPin)
      .map((img) => ({ img, i: info(img), top: img.getBoundingClientRect().top + scrollY }))
      .sort((a, b) => a.top - b.top)
      .filter(({ i }) => (seen.has(i.path) ? false : seen.add(i.path)));
  }

  // ---------- UI (shadow DOM so Pinterest styles can't touch it) ----------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  const ICON = {
    copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
    down: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>',
    check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg>'
  };
  root.innerHTML = `
    <style>
      *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
      .hover{position:fixed;display:none;gap:6px}
      .hover.show{display:flex}
      button{border:0;cursor:pointer;color:#fff;font-size:13px;font-weight:600}
      .hover button{width:32px;height:32px;border-radius:50%;background:rgba(0,0,0,.72);display:grid;place-items:center;backdrop-filter:blur(6px)}
      .hover button:hover{background:#000}
      .hover .sel.on{background:#2f6bff}
      .bar{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);display:none;align-items:center;gap:6px;padding:6px 6px 6px 16px;border-radius:999px;background:#111;color:#fff;font-size:13px;box-shadow:0 6px 24px rgba(0,0,0,.35)}
      .bar.show{display:flex}
      .bar span{margin-right:6px;white-space:nowrap}
      .bar button{padding:8px 14px;border-radius:999px;background:#2a2a2a}
      .bar button:hover{background:#3a3a3a}
      .bar button.main{background:#2f6bff}
      .toast{position:fixed;left:50%;bottom:80px;transform:translateX(-50%);padding:9px 16px;border-radius:999px;background:#111;color:#fff;font-size:13px;opacity:0;transition:opacity .15s;pointer-events:none;white-space:nowrap;box-shadow:0 6px 24px rgba(0,0,0,.35)}
      .toast.show{opacity:1}
      .toast.err{background:#c62828}
    </style>
    <div class="hover">
      <button class="copy" title="Copy full size (C)">${ICON.copy}</button>
      <button class="down" title="Download full size (D)">${ICON.down}</button>
      <button class="sel" title="Select pin (X)">${ICON.check}</button>
    </div>
    <div class="bar">
      <span class="count"></span>
      <button class="main sheet" title="Copy all selected as one numbered image (S)">Copy sheet</button>
      <button class="dl" title="Save all selected into one folder">Download</button>
      <button class="links" title="Copy full size links of all selected">Copy links</button>
      <button class="clear" title="Unselect all (Esc)">Clear</button>
    </div>
    <div class="toast"></div>`;
  document.documentElement.appendChild(host);

  const $ = (s) => root.querySelector(s);
  const hover = $('.hover'), bar = $('.bar'), toastEl = $('.toast');
  let toastTimer = 0;
  function toast(text, err = false, ms = 1800) {
    toastEl.textContent = text;
    toastEl.classList.toggle('err', err);
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  // ---------- hover tracking ----------
  function place() {
    if (!current || !current.isConnected) return hover.classList.remove('show');
    const r = current.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return hover.classList.remove('show');
    hover.style.top = Math.max(r.top + 8, 8) + 'px';
    hover.style.left = r.right - 8 - 3 * 32 - 2 * 6 + 'px';
    const i = info(current);
    $('.sel').classList.toggle('on', !!(i && selected.has(i.path)));
    hover.classList.add('show');
  }
  function setCurrent(img) {
    current = img;
    place();
  }
  function check() {
    raf = 0;
    if (!enabled) return;
    const els = document.elementsFromPoint(mx, my);
    if (els[0] === host) return; // mouse is on our buttons, keep current pin
    const img = els.find(isPin) || null;
    if (img !== current) setCurrent(img);
  }
  document.addEventListener('mousemove', (e) => {
    mx = e.clientX; my = e.clientY;
    if (!raf) raf = requestAnimationFrame(check);
  }, { passive: true });
  let scrollTimer = 0;
  addEventListener('scroll', () => {
    if (!raf) raf = requestAnimationFrame(check);
    place();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(syncMarks, 200);
  }, { passive: true, capture: true });

  // ---------- actions ----------
  async function toPng(i) {
    const res = await send({ type: 'data', ...i });
    const blob = dataUrlToBlob(res.dataUrl);
    const bmp = await createImageBitmap(blob);
    const size = `${bmp.width}×${bmp.height}`;
    let png = blob;
    if (blob.type !== 'image/png') {
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0);
      png = await c.convertToBlob({ type: 'image/png' });
    }
    bmp.close();
    return { png, size };
  }

  async function copyImg(img) {
    const i = info(img);
    if (!i) return;
    toast('Copying full size…', false, 0);
    let size = '';
    try {
      // Passing a promise keeps Chrome's click permission alive while the image loads
      const job = toPng(i).then((r) => { size = r.size; return r.png; });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': job })]);
      toast(`Copied · ${size}`);
    } catch (e) {
      toast('Copy failed, click the page once and try again', true, 2600);
    }
  }

  async function downloadItems(items, label) {
    if (!items.length) return;
    toast(items.length > 1 ? `Saving ${items.length} pins…` : 'Saving…', false, 0);
    try {
      // One pin goes straight into Pin Grab (no new folder). Batches get one smartly named folder.
      // Everything goes in one folder; the smart name goes in the file name instead
      const name = `${clean(sheetName(items))} ${today()}`;
      const { count } = await send({ type: 'download', items, name });
      toast(count > 1 ? `${label || 'Saved'} ${count} pins as "${name}"` : `Saved as "${name}"`, false, 2600);
    } catch {
      toast('Download failed', true);
    }
  }

  async function copyLinks(items) {
    if (!items.length) return;
    toast('Getting links…', false, 0);
    try {
      const job = Promise.all(items.map((i) => send({ type: 'resolve', ...i }).then((r) => r.url)))
        .then((urls) => new Blob([urls.join('\n')], { type: 'text/plain' }));
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': job })]);
      toast(items.length > 1 ? `Copied ${items.length} links` : 'Link copied');
    } catch {
      toast('Could not copy links', true);
    }
  }

  // ---------- selection ----------
  function updateBar() {
    $('.count').textContent = `${selected.size} / ${MAX_SEL}`;
    bar.classList.toggle('show', selected.size > 0);
    place();
  }
  function syncMarks() {
    // Pinterest reuses image slots while scrolling, so keep marks accurate
    for (const img of document.images) {
      const i = info(img);
      img.classList.toggle('pg-selected', !!(i && selected.has(i.path)));
      img.classList.toggle('pg-copied', !!(i && copied.has(i.path) && !selected.has(i.path)));
    }
  }
  function toggleSel(img) {
    const i = info(img);
    if (!i) return;
    if (selected.has(i.path)) selected.delete(i.path);
    else if (selected.size >= MAX_SEL) return toast('Sheet full (9). Copy it first', true);
    else selected.set(i.path, { ...i, alt: img.alt || '' });
    syncMarks();
    updateBar();
  }
  function selectAll() {
    // Fills the sheet with the next loaded pins you haven't copied yet
    const free = MAX_SEL - selected.size;
    const pins = allPins().filter(({ i }) => !selected.has(i.path) && !copied.has(i.path)).slice(0, free);
    pins.forEach(({ i, img }) => selected.set(i.path, { ...i, alt: img.alt || '' }));
    syncMarks();
    updateBar();
    toast(pins.length ? `Added ${pins.length} pins, ${selected.size} / ${MAX_SEL}` : 'Sheet is full or no new pins loaded');
  }

  // ---------- copy as sheet ----------
  function layout(n) {
    const cols = n <= 2 ? n : n === 4 ? 2 : 3;
    return { cols, rows: Math.ceil(n / cols) };
  }
  async function buildSheet(items, start) {
    const bmps = await Promise.all(
      items.map((i) => send({ type: 'sheetData', ...i }).then((r) => createImageBitmap(dataUrlToBlob(r.dataUrl))))
    );
    const CELL = 480, GAP = 10;
    const { cols, rows } = layout(bmps.length);
    const c = new OffscreenCanvas(cols * CELL + (cols + 1) * GAP, rows * CELL + (rows + 1) * GAP);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#161616';
    ctx.fillRect(0, 0, c.width, c.height);
    bmps.forEach((b, k) => {
      const x = GAP + (k % cols) * (CELL + GAP);
      const y = GAP + Math.floor(k / cols) * (CELL + GAP);
      const s = Math.min(CELL / b.width, CELL / b.height); // fit whole pin, no cropping
      const w = b.width * s, h = b.height * s;
      ctx.drawImage(b, x + (CELL - w) / 2, y + (CELL - h) / 2, w, h);
      b.close();
      // number tag
      const label = String(start + k);
      ctx.font = 'bold 26px -apple-system, Helvetica, Arial, sans-serif';
      const tw = ctx.measureText(label).width + 18;
      ctx.fillStyle = '#ffe600';
      ctx.fillRect(x + 8, y + 8, tw, 36);
      ctx.fillStyle = '#000';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + 17, y + 27);
    });
    return c.convertToBlob({ type: 'image/png' });
  }
  // ---------- smart sheet names ----------
  // Pinterest descriptions often start with "This may contain:", so those words are ignored
  const STOP = new Set('contain contains containing could might shows showing picture pictures there here near next onto this that with from your into have will when what they them their there about more most best ideas idea inspiration inspo design designs photo photos image images pinterest pins pin aesthetic style styles very just like also only some these those over under each other than then were been being make made does using used home free new for and the are you our its can how why who all any one two get see'.split(' '));
  const title = (s) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).trim();
  const NOT_BOARD = new Set(['pin', 'search', 'ideas', 'today', 'business', 'settings', 'shopping', 'videos', 'explore']);
  function sheetName(items) {
    const u = new URL(location.href);
    // 1. Search words
    const q = u.searchParams.get('q');
    if (q) return title(q);
    const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    // 2. Topic pages like /ideas/modern-houses/123/
    if (parts[0] === 'ideas' && parts[1]) return title(parts[1].replace(/-/g, ' '));
    // 3. Boards like /username/board-name/
    if (parts.length >= 2 && !NOT_BOARD.has(parts[0]) && !NOT_BOARD.has(parts[1]) && !parts[1].startsWith('_')) {
      return title(parts[1].replace(/-/g, ' '));
    }
    // 4. Words the selected pins' descriptions share
    const counts = new Map(); // word -> [times seen, total position]
    items.forEach(({ alt }) => {
      const list = (alt || '').toLowerCase().match(/[a-z]{4,}/g) || [];
      new Set(list).forEach((w) => {
        if (STOP.has(w)) return;
        const c = counts.get(w) || [0, 0];
        counts.set(w, [c[0] + 1, c[1] + list.indexOf(w)]);
      });
    });
    const top = [...counts]
      .filter(([, c]) => c[0] >= Math.min(2, items.length))
      .sort((a, b) => b[1][0] - a[1][0])
      .slice(0, 2)
      .sort((a, b) => a[1][1] / a[1][0] - b[1][1] / b[1][0]) // keep natural word order, e.g. Marble Kitchen
      .map(([w]) => w);
    return top.length ? title(top.join(' ')) : 'Pinterest Picks';
  }
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const clean = (s) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Pinterest Picks';
  function blobToDataUrl(blob) {
    return new Promise((ok, fail) => {
      const fr = new FileReader();
      fr.onload = () => ok(fr.result);
      fr.onerror = fail;
      fr.readAsDataURL(blob);
    });
  }

  async function copySheet() {
    const items = [...selected.values()];
    if (!items.length) return toast('Select some pins first', true);
    const start = nextNum;
    const end = start + items.length - 1;
    const name = clean(sheetName(items));
    toast(`Making sheet of ${items.length}…`, false, 0);
    const sheet = buildSheet(items, start);
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': sheet })]);
      // Fresh start for the next batch
      items.forEach((i) => copied.add(i.path));
      nextNum = end + 1;
      chrome.storage.local.set({ nextNum, copied: [...copied].slice(-3000) });
      clearSel();
      toast(items.length > 1 ? `Copied sheet · pins ${start} to ${end}. Paste it in Claude` : `Copied sheet · pin ${start}`, false, 3000);
    } catch {
      toast('Sheet copy failed, click the page once and try again', true, 2600);
    }
    saveSheet(sheet, name, start, end);
  }

  async function saveSheet(sheetPromise, name, start, end) {
    const { saveSheets } = await chrome.storage.sync.get({ saveSheets: true });
    if (!saveSheets) return;
    try {
      const d = new Date();
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const range = start === end ? `pin ${start}` : `pins ${start}-${end}`;
      const res = await send({
        type: 'saveSheet',
        dataUrl: await blobToDataUrl(await sheetPromise),
        filename: `Pin Grab/Inspo Packs/${name} ${date} ${range}.png`
      });
      if (res.ok) setTimeout(() => toast(`Saved "${name}" to Inspo Packs`, false, 2600), 1200);
      else setTimeout(() => toast('Drive not connected? Sheet copied but not saved', true, 3500), 1200);
    } catch {
      setTimeout(() => toast('Sheet copied but not saved', true, 3000), 1200);
    }
  }
  function clearSel() {
    selected.clear();
    syncMarks();
    updateBar();
  }
  function grabPage() {
    const items = allPins().slice(0, grabCount).map((p) => ({ ...p.i, alt: p.img.alt || '' }));
    if (!items.length) return toast('No pins found on this page', true);
    downloadItems(items, 'Grabbed');
  }

  // ---------- button clicks ----------
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  $('.copy').addEventListener('click', (e) => { stop(e); current && copyImg(current); });
  $('.down').addEventListener('click', (e) => { stop(e); const i = current && info(current); i && downloadItems([{ ...i, alt: current.alt || '' }]); });
  $('.sel').addEventListener('click', (e) => { stop(e); current && toggleSel(current); });
  $('.sheet').addEventListener('click', (e) => { stop(e); copySheet(); });
  $('.dl').addEventListener('click', (e) => { stop(e); downloadItems([...selected.values()]); });
  $('.links').addEventListener('click', (e) => { stop(e); copyLinks([...selected.values()]); });
  $('.clear').addEventListener('click', (e) => { stop(e); clearSel(); });

  // ---------- keyboard shortcuts ----------
  document.addEventListener('keydown', (e) => {
    if (!enabled || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const k = e.key.toLowerCase();
    const i = current && info(current);
    const act = {
      c: () => i && copyImg(current),
      d: () => i && downloadItems([{ ...i, alt: current.alt || '' }]),
      x: () => i && toggleSel(current),
      l: () => i && copyLinks([i]),
      o: () => i && send({ type: 'open', ...i }),
      a: selectAll,
      s: copySheet,
      g: grabPage,
      escape: () => selected.size && clearSel()
    }[k];
    if (!act) return;
    if (['c', 'd', 'x', 'l', 'o'].includes(k) && !i) return; // needs a hovered pin
    if (k === 'escape' && !selected.size) return;
    stop(e);
    act();
  }, true);

  // ---------- popup "Grab this page" ----------
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type === 'grabPage') { grabPage(); reply({ ok: true }); }
    if (msg.type === 'downloadSelected') { downloadItems([...selected.values()]); reply({ count: selected.size }); }
  });
})();

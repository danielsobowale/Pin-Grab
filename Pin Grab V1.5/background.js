// Pin Grab background: finds the full size version of a pin and fetches/downloads it.
// Runs here (not in the page) so Pinterest's image server can't block the request.

const EXTS = ['jpg', 'png', 'webp', 'gif'];
const cache = new Map(); // hash path -> best working URL

function candidates(path, ext) {
  const list = [ext, ...EXTS.filter((e) => e !== ext)].map(
    (e) => `https://i.pinimg.com/originals/${path}.${e}`
  );
  // Fallbacks for the odd pin with no original stored
  list.push(`https://i.pinimg.com/1200x/${path}.${ext}`, `https://i.pinimg.com/736x/${path}.${ext}`);
  return list;
}

async function exists(url) {
  try {
    let r = await fetch(url, { method: 'HEAD' });
    if (r.status === 405) r = await fetch(url);
    return r.ok;
  } catch {
    return false;
  }
}

async function resolve(path, ext) {
  if (cache.has(path)) return cache.get(path);
  const list = candidates(path, ext);
  for (const url of list) {
    if (await exists(url)) {
      cache.set(path, url);
      return url;
    }
  }
  return list[list.length - 1];
}

function toDataUrl(blob) {
  return new Promise((ok, fail) => {
    const fr = new FileReader();
    fr.onload = () => ok(fr.result);
    fr.onerror = fail;
    fr.readAsDataURL(blob);
  });
}

function clean(s) {
  return (s || 'Pinterest').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Pinterest';
}

async function download(items, name) {
  // All files land in one folder: Downloads/Pin Grab/<smart name> 01.jpg, 02.jpg...
  const base = clean(name || 'Pinterest Picks');
  const numbered = items.length > 1;
  let count = 0;
  for (let i = 0; i < items.length; i++) {
    const { path, ext } = items[i];
    const url = await resolve(path, ext);
    const realExt = (url.match(/\.(\w+)$/) || [, ext])[1];
    const num = numbered ? ' ' + String(i + 1).padStart(2, '0') : '';
    try {
      await chrome.downloads.download({
        url,
        filename: `Pin Grab/${base}${num}.${realExt}`,
        conflictAction: 'uniquify',
        saveAs: false
      });
      count++;
    } catch {}
  }
  return count;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    switch (msg.type) {
      case 'resolve':
        return { url: await resolve(msg.path, msg.ext) };
      case 'saveSheet': {
        // Saves the sheet, then waits to see if it actually landed (fails if a linked external drive is unplugged)
        const id = await chrome.downloads.download({
          url: msg.dataUrl,
          filename: msg.filename,
          conflictAction: 'uniquify',
          saveAs: false
        });
        return await new Promise((ok) => {
          const done = (r) => { chrome.downloads.onChanged.removeListener(watch); clearTimeout(t); ok(r); };
          const watch = (d) => {
            if (d.id !== id || !d.state) return;
            if (d.state.current === 'complete') done({ ok: true });
            if (d.state.current === 'interrupted') done({ ok: false });
          };
          chrome.downloads.onChanged.addListener(watch);
          const t = setTimeout(() => done({ ok: true }), 15000);
          // In case it already finished before we started watching
          chrome.downloads.search({ id }).then(([d]) => {
            if (d && d.state === 'complete') done({ ok: true });
            if (d && d.state === 'interrupted') done({ ok: false });
          });
        });
      }
      case 'sheetData': {
        // Sheets only need ~480px per pin, so grab Pinterest's 736px version directly.
        // One request, small file. Falls back to the full size search if it's missing.
        let url = `https://i.pinimg.com/736x/${msg.path}.${msg.ext}`;
        let res = await fetch(url);
        if (!res.ok) {
          url = await resolve(msg.path, msg.ext);
          res = await fetch(url);
        }
        if (!res.ok) throw new Error('fetch failed');
        return { url, dataUrl: await toDataUrl(await res.blob()) };
      }
      case 'data': {
        const url = await resolve(msg.path, msg.ext);
        const res = await fetch(url);
        if (!res.ok) throw new Error('fetch failed');
        return { url, dataUrl: await toDataUrl(await res.blob()) };
      }
      case 'download':
        return { count: await download(msg.items, msg.name) };
      case 'open':
        await chrome.tabs.create({ url: await resolve(msg.path, msg.ext) });
        return { ok: true };
    }
  })()
    .then(reply)
    .catch((e) => reply({ error: String(e && e.message ? e.message : e) }));
  return true; // keep channel open for async reply
});

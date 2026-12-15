const on = document.getElementById('on');
const count = document.getElementById('count');
const msg = document.getElementById('msg');

const save = document.getElementById('save');
chrome.storage.sync.get({ saveSheets: true }, (s) => (save.checked = s.saveSheets));
save.addEventListener('change', () => chrome.storage.sync.set({ saveSheets: save.checked }));

chrome.storage.sync.get({ enabled: true, grabCount: 20 }, (s) => {
  on.checked = s.enabled;
  count.value = s.grabCount;
});

on.addEventListener('change', () => chrome.storage.sync.set({ enabled: on.checked }));
count.addEventListener('change', () => {
  const n = Math.min(200, Math.max(1, parseInt(count.value, 10) || 20));
  count.value = n;
  chrome.storage.sync.set({ grabCount: n });
});

document.getElementById('reset').addEventListener('click', () => {
  chrome.storage.local.set({ nextNum: 1, copied: [] }, () => {
    document.getElementById('resetNote').textContent = 'Done. Next sheet starts at 1.';
  });
});

document.getElementById('grab').addEventListener('click', async () => {
  msg.textContent = '';
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/pinterest\./.test(tab.url || '')) {
    msg.textContent = 'Open a Pinterest search or board first.';
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: 'grabPage' }, () => {
    if (chrome.runtime.lastError) msg.textContent = 'Refresh the Pinterest tab once, then try again.';
    else window.close();
  });
});

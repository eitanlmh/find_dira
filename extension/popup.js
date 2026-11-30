const en = !navigator.language.startsWith('he');
const T = en
  ? {
      intro: 'Open your Facebook groups feed and scroll as usual: apartment posts go to your FindDira.',
      url: 'FindDira address',
      key: 'FindDira key (Settings → Listing sources → Facebook groups)',
      save: 'Save & test',
      capture: 'Capture this page now',
      feed: 'Open groups feed',
      connected: (n) => `Connected as ${n}`,
      stats: (s) => `Sent ${s.sent} posts · ${s.listings} apartments (${s.inserted} new)` + (s.lastSync ? ` · ${new Date(s.lastSync).toLocaleTimeString()}` : ''),
      errors: { not_configured: 'Set the address and key first', unreachable: "Can't reach FindDira", unauthorized: 'Wrong key', permission: 'Permission to reach this address was declined' },
      captured: (n) => `Read ${n} posts on this page`,
      notFacebook: 'Open a Facebook group page first',
    }
  : {
      intro: 'פתחו את פיד הקבוצות בפייסבוק וגללו כרגיל: פוסטים של דירות נשלחים ל-FindDira שלכם.',
      url: 'כתובת FindDira',
      key: 'מפתח FindDira (הגדרות ← מקורות ← קבוצות פייסבוק)',
      save: 'שמירה ובדיקה',
      capture: 'לאסוף מהעמוד עכשיו',
      feed: 'לפיד הקבוצות',
      connected: (n) => `מחובר בתור ${n}`,
      stats: (s) => `נשלחו ${s.sent} פוסטים · ${s.listings} דירות (${s.inserted} חדשות)` + (s.lastSync ? ` · ${new Date(s.lastSync).toLocaleTimeString('he-IL')}` : ''),
      errors: { not_configured: 'קודם להזין כתובת ומפתח', unreachable: 'אין חיבור ל-FindDira', unauthorized: 'מפתח שגוי', permission: 'לא אושרה גישה לכתובת הזאת' },
      captured: (n) => `נקראו ${n} פוסטים בעמוד`,
      notFacebook: 'קודם לפתוח עמוד של קבוצה בפייסבוק',
    };
if (en) {
  document.documentElement.dir = 'ltr';
  document.documentElement.lang = 'en';
}
for (const el of document.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];

const $ = (id) => document.getElementById(id);
const status = (text, cls = 'muted') => {
  $('status').textContent = text;
  $('status').className = cls;
};

async function refresh() {
  const { fdUrl, fdKey, stats, lastError } = await chrome.storage.local.get(['fdUrl', 'fdKey', 'stats', 'lastError']);
  $('url').value = fdUrl || 'http://localhost:8787';
  $('key').value = fdKey || '';
  $('stats').textContent = stats ? T.stats(stats) : '';
  if (lastError) status(T.errors[lastError] || lastError, 'err');
}

$('save').addEventListener('click', async () => {
  let origin;
  try {
    origin = new URL($('url').value.trim()).origin;
  } catch {
    return status(T.errors.not_configured, 'err');
  }
  const key = $('key').value.trim();
  if (!key) return status(T.errors.not_configured, 'err');
  const granted = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || (await chrome.permissions.request({ origins: [`${origin}/*`] }));
  if (!granted) return status(T.errors.permission, 'err');
  await chrome.storage.local.set({ fdUrl: origin, fdKey: key, lastError: null });
  try {
    const res = await fetch(`${origin}/api/me`, { headers: { authorization: `Bearer ${key}` } });
    if (res.status === 401) return status(T.errors.unauthorized, 'err');
    const me = await res.json();
    status(T.connected(me.name), 'ok');
  } catch {
    status(T.errors.unreachable, 'err');
  }
});

$('capture').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'fd-capture' });
    status(T.captured(res.posts), 'ok');
    setTimeout(refresh, 2500);
  } catch {
    status(T.notFacebook, 'err');
  }
});

refresh();

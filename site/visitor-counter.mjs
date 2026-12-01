const counter = document.getElementById('visitor-count');
const key = 'loa-gem-roster:daily-visit';
const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
const endpoint = local ? '/api/visits' : 'https://loa-gem-roster-kr.chrcra89.chatgpt.site/api/visits';

async function loadCounts(day, retryDate = true) {
  let token;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved?.day === day && typeof saved.token === 'string') {
      if (!saved.recorded) token = saved.token;
    } else {
      const id = crypto.randomUUID();
      localStorage.setItem(key, JSON.stringify({ day, token: id }));
      token = id;
    }
  } catch { /* The public totals are still available when storage is blocked. */ }

  const response = await fetch(endpoint, {
    method: token ? 'POST' : 'GET',
    ...(token ? { body: `${day}:${token}` } : {}),
    credentials: 'omit',
    signal: AbortSignal.timeout(5000),
  });
  const data = await response.json();
  if (retryDate && data.day && data.day !== day) return loadCounts(data.day, false);
  if (!response.ok || !Number.isSafeInteger(data.today) || !Number.isSafeInteger(data.total)) return;
  if (token) {
    try {
      const latest = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (latest?.token === token) localStorage.setItem(key, JSON.stringify({ day, token, recorded: true }));
    } catch { /* The server already recorded the visit. */ }
  }
  counter.querySelector('[data-today]').textContent = data.today.toLocaleString('ko-KR');
  counter.querySelector('[data-total]').textContent = data.total.toLocaleString('ko-KR');
  counter.hidden = false;
}

const day = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
loadCounts(day).catch(() => {});

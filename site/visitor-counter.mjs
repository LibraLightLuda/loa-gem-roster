const counter = document.getElementById('visitor-count');
const key = 'loa-gem-roster:visit-browser';
const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
const base = local ? '' : 'https://loa-gem-roster-kr.chrcra89.chatgpt.site';

function browserToken() {
  const saved = localStorage.getItem(key);
  if (saved) return saved;
  const token = crypto.randomUUID();
  localStorage.setItem(key, token);
  return token;
}

async function loadCounts() {
  let token;
  try {
    // Coordinate first visits from multiple tabs sharing one browser profile.
    token = navigator.locks ? await navigator.locks.request(key, browserToken) : browserToken();
  } catch { /* Visitors with browser storage blocked can still see the public counts. */ }

  const response = await fetch(`${base}/api/visits?v=2`, {
    method: token ? 'POST' : 'GET',
    body: token,
    credentials: 'omit',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return;
  const data = await response.json();
  if (!Number.isSafeInteger(data.today) || !Number.isSafeInteger(data.total)) return;
  counter.querySelector('[data-today]').textContent = data.today.toLocaleString('ko-KR');
  counter.querySelector('[data-total]').textContent = data.total.toLocaleString('ko-KR');
  counter.hidden = false;
}

loadCounts().catch(() => {});

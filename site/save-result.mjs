// Keep the exported board and the full roster table at the same width on every device.
const WIDTH = 1040;

async function inlineAsset(url) {
  const response = await fetch(url, { mode: 'same-origin' });
  if (!response.ok) throw new Error('결과 이미지 리소스 로드 실패');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function snapshot(result, title) {
  const page = document.createElement('div');
  page.className = 'export-page';
  const heading = document.createElement('p');
  heading.className = 'eyebrow';
  heading.textContent = `원정대 보석실 · ${title}`;
  const copy = result.cloneNode(true);
  page.append(heading, copy);
  // Selects store the user's selection as a property, not in the cloned HTML.
  for (const select of copy.querySelectorAll('select')) {
    const value = document.createElement('strong');
    value.textContent = result.querySelector(`#${select.id}`).selectedOptions[0]?.textContent;
    select.replaceWith(value);
  }
  const peak = copy.querySelector('#peak-mode');
  if (peak) {
    if (result.querySelector('#fixed-rank')?.value) peak.parentElement.remove();
    else {
      peak.parentElement.textContent = peak.checked ? '고점 우선' : '균등 배분';
      copy.querySelector('.fixed-option')?.remove();
    }
  }
  copy.querySelectorAll('#combine, #roster-scroll-help, [hidden], details:not([open]), button, .save-status')
    .forEach(node => node.remove());
  return page;
}

async function embedResources(page) {
  const assets = new Map();
  const embed = url => {
    if (!assets.has(url)) assets.set(url, inlineAsset(url));
    return assets.get(url);
  };
  const style = document.createElement('style');
  const sheets = Array.from(document.querySelectorAll('link[rel="stylesheet"]'), link => link.sheet)
    .filter(sheet => sheet && new URL(sheet.href).origin === location.origin);
  const css = sheets.flatMap(sheet => Array.from(sheet.cssRules, rule => rule.cssText)).join('\n');
  const font = new URL('./assets/noto-sans-kr-ui.woff2', import.meta.url);
  style.textContent = css.replaceAll(':root', '.export-page')
    .replace(/url\("[^"]*noto-sans-kr-ui\.woff2"\)/, `url("${await embed(font.href)}")`) + `
    .export-page { padding: 24px; width: ${WIDTH}px; }
    .export-page > p { margin-bottom: 16px; }
    .export-page * { animation: none !important; transition: none !important; }
    .export-page summary::after { display: none; }
    .export-page #compare-result { margin: 0; }
    .export-page .chart-heading strong { color: var(--accent); }
  `;
  page.prepend(style);
  await Promise.all(Array.from(page.querySelectorAll('img'), async image => {
    image.loading = 'eager';
    image.src = await embed(image.src);
  }));
}

// Measure in an isolated viewport so mobile media queries and duplicate IDs
// cannot affect the live page. Use the same CSS viewport in the SVG below.
async function measure(page) {
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;left:-20000px;top:0;border:0;width:${WIDTH}px;height:1px;overflow:hidden`;
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  document.body.append(frame);
  try {
    const doc = frame.contentDocument;
    doc.documentElement.style.overflow = 'hidden';
    doc.body.append(page);
    await Promise.all(Array.from(doc.images, img => img.decode()));
    page.getBoundingClientRect();
    await doc.fonts.ready;
    return Math.ceil(page.getBoundingClientRect().height);
  } finally {
    frame.remove();
  }
}

export async function saveResult(result, title, names) {
  const page = snapshot(result, title);
  await embedResources(page);
  const height = await measure(page);
  const html = new XMLSerializer().serializeToString(page);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}">
    <foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await image.decode();

  // Cap canvas memory for long, fully expanded results on mobile.
  const scale = Math.min(2, 8192 / height, Math.sqrt(12000000 / (WIDTH * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(WIDTH * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG 생성 실패');
  const link = document.createElement('a');
  link.download = `${title}_${names}.png`;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// GitHub Pages serves static files alone. Cloudflare Pages and the local server serve the API on the same origin.
export const apiBase = location.origin === 'https://libralightluda.github.io'
  ? 'https://loa-gem-roster-kr.chrcra89.chatgpt.site' : '';

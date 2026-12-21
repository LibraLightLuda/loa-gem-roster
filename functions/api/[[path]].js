import worker from '../../server/worker.mjs';

export function onRequest(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin');
  const url = new URL(request.url);
  const allowed = url.pathname === '/api/gem-prices' && origin === 'https://libralightluda.github.io' ? origin : url.origin;
  return worker.fetch(request, env, context, allowed);
}

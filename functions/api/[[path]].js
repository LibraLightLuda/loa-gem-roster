import worker from '../../server/worker.mjs';

export function onRequest(context) {
  const { request, env } = context;
  return worker.fetch(request, env, context, new URL(request.url).origin);
}

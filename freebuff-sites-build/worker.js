const IOSDOWN_FILE = '/iosdown';

function isIosDownPath(pathname) {
  return pathname === '/iosdown' || pathname === '/iosdown/';
}

async function serveIosConfig(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: {Allow: 'GET, HEAD'},
    });
  }

  const assetUrl = new URL(IOSDOWN_FILE, request.url);
  const assetResponse = await env.ASSETS.fetch(new Request(assetUrl.toString(), {method: 'GET'}));
  if (!assetResponse.ok) {
    return new Response('Not Found', {status: 404});
  }

  const body = await assetResponse.arrayBuffer();
  const headers = new Headers();
  headers.set('Content-Type', 'application/x-apple-aspen-config');
  headers.set('Content-Disposition', 'attachment; filename="StarYak Chat.mobileconfig"');
  headers.set('Content-Length', String(body.byteLength));
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');

  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (isIosDownPath(url.pathname)) {
      return serveIosConfig(request, env);
    }
    if (url.pathname === '/StarYakChat.apk') {
      const asset = await env.ASSETS.fetch(request);
      const headers = new Headers(asset.headers);
      headers.set('Content-Type', 'application/vnd.android.package-archive');
      headers.set('Content-Disposition', 'attachment; filename="StarYakChat.apk"');
      headers.set('Cache-Control', 'no-cache');
      return new Response(asset.body, {status: asset.status, headers});
    }
    return env.ASSETS.fetch(request);
  },
};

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

// Nach einem Update fragt eine noch offene alte Seite nach Dateien, die es nicht mehr gibt.
// Statt eines schwarzen Bildes lädt sie sich dann selbst neu (höchstens dreimal pro Minute).
const RELOAD_SCRIPT = `try {
  const key = 'sy-update-reload';
  const old = JSON.parse(sessionStorage.getItem(key) || '{"n":0,"t":0}');
  const n = Date.now() - old.t > 60000 ? 0 : old.n;
  if (n < 3) {
    sessionStorage.setItem(key, JSON.stringify({n: n + 1, t: Date.now()}));
    setTimeout(() => location.reload(), n * 3000);
  }
} catch {}
`;

async function serveBuildFile(request, env, pathname) {
  const asset = await env.ASSETS.fetch(request);
  if (!(asset.headers.get('Content-Type') || '').includes('text/html')) return asset;
  const headers = {'Cache-Control': 'no-store'};
  if (!pathname.endsWith('.js')) return new Response('Not Found', {status: 404, headers});
  headers['Content-Type'] = 'text/javascript; charset=utf-8';
  return new Response(RELOAD_SCRIPT, {headers});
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
    if (url.pathname.startsWith('/assets/')) {
      return serveBuildFile(request, env, url.pathname);
    }
    return env.ASSETS.fetch(request);
  },
};

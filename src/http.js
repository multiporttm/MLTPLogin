const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; script-src https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  // "no-referrer" would make browsers send "Origin: null" on our own form posts.
  'referrer-policy': 'same-origin',
  'cache-control': 'no-store',
};

const withCookies = (headers, cookies) => {
  for (const c of cookies) headers.append('set-cookie', c);
  return headers;
};

export const html = (body, status = 200, cookies = []) => new Response(body, {
  status,
  headers: withCookies(new Headers({ ...SECURITY_HEADERS, 'content-type': 'text/html; charset=utf-8' }), cookies),
});

export const redirect = (location, cookies = []) => new Response(null, {
  status: 303,
  headers: withCookies(new Headers({ ...SECURITY_HEADERS, location }), cookies),
});

export const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*', ...extra },
});

export function cookieJar(request) {
  const secure = new URL(request.url).protocol === 'https:';
  const prefix = secure ? '__Host-' : '';
  const all = Object.fromEntries((request.headers.get('cookie') || '').split(';')
    .map((p) => p.trim().split('=')).filter((p) => p.length === 2));
  return {
    get: (name) => all[prefix + name],
    set: (name, value, maxAge) =>
      `${prefix}${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`,
  };
}

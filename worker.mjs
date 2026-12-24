import { handleRsvp } from './rsvp.mjs';

// Static pages and images are served by Cloudflare before this handler.
export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/rsvp/')) return handleRsvp(request, env, path);
    if (path !== '/api/iban') {
      return new Response('Not found', { status: 404 });
    }

    const headers = {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    };
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
    }

    // Only expose a correctly formatted Portuguese IBAN with a valid checksum.
    const iban = (env.WEDDING_IBAN || '').replace(/\s/g, '').toUpperCase();
    if (!/^PT50\d{21}$/.test(iban) || BigInt(iban.slice(4) + '252950') % 97n !== 1n) {
      return new Response(null, { status: 503, headers });
    }
    return Response.json({ iban }, { headers });
  },
};

/**
 * Cloudflare Worker: serves this site at  https://kacamatamoo.co.id/educational/...
 * The files themselves are hosted on GitHub Pages; everything else on
 * kacamatamoo.co.id is untouched (the Worker only runs on the /educational route).
 *
 * Setup (see the steps you were given):
 *   1. GitHub repository must be named "educational", published with GitHub Pages.
 *   2. Replace YOUR-GITHUB-USERNAME below.
 *   3. Cloudflare → Workers → create Worker → paste this file → Deploy.
 *   4. Add route:  kacamatamoo.co.id/educational*  → this Worker.
 *
 * Result:
 *   kacamatamoo.co.id/educational/                  → home (redirects to Lens Thickness)
 *   kacamatamoo.co.id/educational/lens_thickness    → Lens Thickness page
 */

const GITHUB_PAGES = 'https://YOUR-GITHUB-USERNAME.github.io'; // ← change this
const PREFIX = '/educational'; // must match the GitHub repository name

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // /educational  →  /educational/
    if (url.pathname === PREFIX) {
      return Response.redirect(`${url.origin}${PREFIX}/${url.search}`, 301);
    }

    // Clean URLs: /educational/lens_thickness.html  →  /educational/lens_thickness
    if (url.pathname.endsWith('.html') && !url.pathname.endsWith('/index.html')) {
      return Response.redirect(`${url.origin}${url.pathname.slice(0, -5)}${url.search}`, 301);
    }

    // Fetch the same path from GitHub Pages (it serves /x as x.html)
    const upstream = await fetch(GITHUB_PAGES + url.pathname + url.search, {
      method: request.method,
      headers: { Accept: request.headers.get('Accept') || '*/*' },
      redirect: 'manual',
    });

    // Keep visitors on kacamatamoo.co.id if GitHub answers with a redirect
    const response = new Response(upstream.body, upstream);
    const location = response.headers.get('Location');
    if (location) response.headers.set('Location', location.replace(GITHUB_PAGES, url.origin));
    return response;
  },
};

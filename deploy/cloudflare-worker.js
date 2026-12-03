/**
 * Cloudflare Worker: serves this site at  https://kacamatamoo.co.id/educational/...
 * The files themselves are hosted on GitHub Pages; everything else on
 * kacamatamoo.co.id is untouched (the Worker only runs on the /educational route).
 *
 * Setup (see the steps you were given):
 *   1. GitHub repository "Kacamatamoo-Educational-Website", published with GitHub Pages.
 *   2. Replace YOUR-GITHUB-USERNAME below.
 *   3. Cloudflare → Workers → create Worker → paste this file → Deploy.
 *   4. Add route:  kacamatamoo.co.id/educational*  → this Worker.
 *
 * Result:
 *   kacamatamoo.co.id/educational/                  → home (redirects to Lens Thickness)
 *   kacamatamoo.co.id/educational/lens_thickness    → Lens Thickness page
 *
 * (GitHub serves the files at YOUR-GITHUB-USERNAME.github.io/Kacamatamoo-Educational-Website/...;
 *  this Worker shows them under /educational instead.)
 */

const GITHUB_PAGES = 'https://YOUR-GITHUB-USERNAME.github.io'; // ← change this
const REPO_PATH = '/Kacamatamoo-Educational-Website'; // GitHub repository name, exactly as on GitHub
const PREFIX = '/educational'; // the path on kacamatamoo.co.id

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

    // /educational/...  →  github.io/Kacamatamoo-Educational-Website/...
    // (GitHub Pages serves /x as x.html)
    const repoPath = REPO_PATH + url.pathname.slice(PREFIX.length);
    const upstream = await fetch(GITHUB_PAGES + repoPath + url.search, {
      method: request.method,
      headers: { Accept: request.headers.get('Accept') || '*/*' },
      redirect: 'manual',
    });

    // Keep visitors on kacamatamoo.co.id if GitHub answers with a redirect
    const response = new Response(upstream.body, upstream);
    const location = response.headers.get('Location');
    if (location) {
      response.headers.set(
        'Location',
        location.replace(GITHUB_PAGES + REPO_PATH, url.origin + PREFIX).replace(REPO_PATH + '/', PREFIX + '/'),
      );
    }
    return response;
  },
};

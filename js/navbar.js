/* ==================================================================
 * Shared navbar
 * ------------------------------------------------------------------
 * Every page includes the navbar with these two lines:
 *
 *   <div id="site-navbar" data-active="lens-thickness"></div>
 *   <script src="js/navbar.js"></script>
 *
 * `data-active` is the `id` of the tab to highlight (from NAV_LINKS).
 * To add a new page: create the .html file and add one entry below
 * (href without ".html", e.g. 'uv_protection' for uv_protection.html).
 * ================================================================== */

(function () {
  // href = page file name WITHOUT ".html". The live site (GitHub Pages,
  // edu.kacamatamoo.co.id) shows clean addresses like /lens_thickness;
  // when running locally (Live Server) ".html" is added automatically.
  const NAV_LINKS = [
    { id: 'lens-thickness', label: 'Lens Thickness', href: 'lens_thickness' },
    { id: 'lens-thickness', label: 'Lens Thickness', href: 'lens_thickness' }
    // { id: 'xxx',            label: 'XXX',            href: '#', comingSoon: true },
  ];

  const isLocal = ['localhost', '127.0.0.1', ''].includes(location.hostname);
  const pageUrl = (href) => (href === '#' || !isLocal ? href : `${href}.html`);

  const HOME_HREF = isLocal ? 'index.html' : './';

  const host = document.getElementById('site-navbar');
  if (!host) return;
  const active = host.dataset.active;

  const tabs = NAV_LINKS.map((link) => {
    const isActive = link.id === active;
    const attrs = [
      `href="${pageUrl(link.href)}"`,
      `class="nav-tab${isActive ? ' is-active' : ''}"`,
      isActive ? 'aria-current="page"' : '',
      link.comingSoon ? 'title="Coming soon"' : '',
    ].filter(Boolean).join(' ');
    return `<a ${attrs}>${link.label}</a>`;
  }).join('\n      ');

  host.outerHTML = `
  <header class="navbar">
    <a class="brand" href="${HOME_HREF}" aria-label="Kacamatamoo home">
      <img src="assets/logo-kacamatamoo.png" alt="Kacamatamoo" />
    </a>
    <nav class="nav-pill" aria-label="Tools">
      ${tabs}
    </nav>
    <button class="icon-btn" id="fullscreenBtn" type="button" aria-label="Enter full screen" title="Full screen">
      <svg class="icon-enter" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9V4h5M4 4l6 6M20 9V4h-5M20 4l-6 6M4 15v5h5M4 20l6-6M20 15v5h-5M20 20l-6-6" />
      </svg>
      <svg class="icon-exit" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 4v5H4M9 9 3 3M15 4v5h5M15 9l6-6M9 20v-5H4M9 15l-6 6M15 20v-5h5M15 15l6 6" />
      </svg>
    </button>
  </header>`;

  /* Full screen toggle (shared by every page) */
  const fsBtn = document.getElementById('fullscreenBtn');
  fsBtn.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (err) {
      console.warn('Full screen not available:', err);
    }
  });
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    document.documentElement.classList.toggle('is-fullscreen', on);
    fsBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Enter full screen');
  });
})();

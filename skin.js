/*
 * Pantheon 8 × Lutris Skin Runtime Helper (idempotent, zero-dependency)
 * - Syncs root data-pantheon-lutris / data-pl-* attributes from config.json
 * - Auto-detects Antigravity light/dark theme when mode === "auto"
 * - Adds a crisp Lutris-style centered inset search bar (#pl-lutris-search)
 *   inside the titlebar wired to Antigravity's native search button / Ctrl+K
 * - Adds subtle Lutris downward chevrons on sidebar section headers
 * - Cleanly removes every DOM node, attribute & observer on teardown()
 */
(function initPantheonLutris(cfg) {
  const STYLE_ID = 'pantheon-lutris-css';
  const SEARCH_ID = 'pl-lutris-search';
  const PREV_KEY = '__pantheonLutris';

  // Clean up previous instance cleanly before re-applying (hot reload)
  if (window[PREV_KEY] && typeof window[PREV_KEY].teardown === 'function') {
    window[PREV_KEY].teardown({ keepStyle: true });
  }

  const config = Object.assign(
    {
      enabled: true,
      mode: 'auto',
      accent: 'steel',
      lutrisSearchBar: true,
      tactileHeaderButtons: true,
      recessedSidebarSelection: true,
      overridePrismChrome: true,
      useSystemFonts: true,
    },
    cfg || {}
  );

  if (!config.enabled) {
    const oldStyle = document.getElementById(STYLE_ID);
    if (oldStyle) oldStyle.remove();
    return { applied: false, reason: 'disabled' };
  }

  const html = document.documentElement;
  const detectMode = () => {
    if (config.mode === 'light' || config.mode === 'dark') return config.mode;
    const body = document.body;
    const agTheme = html.getAttribute('data-ag-cs-theme');
    if (agTheme === 'light' || agTheme === 'dark') return agTheme;
    if (body && (body.classList.contains('dark') || body.classList.contains('dark-theme') || body.classList.contains('theme-dark'))) {
      return 'dark';
    }
    if (body && (body.classList.contains('light') || body.classList.contains('theme-light'))) {
      return 'light';
    }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  };

  const applyAttrs = () => {
    html.setAttribute('data-pantheon-lutris', 'on');
    html.setAttribute('data-pl-mode', detectMode());
    html.setAttribute('data-pl-accent', config.accent === 'blueberry' ? 'blueberry' : 'steel');
    html.setAttribute('data-pl-tactile-hdr', config.tactileHeaderButtons ? 'on' : 'off');
    html.setAttribute('data-pl-recessed-sb', config.recessedSidebarSelection ? 'on' : 'off');
    html.setAttribute('data-pl-override-prism', config.overridePrismChrome ? 'on' : 'off');
    html.setAttribute('data-pl-fonts', config.useSystemFonts ? 'on' : 'off');
  };

  const triggerNativeSearch = () => {
    const btn = document.querySelector('[data-testid="sidebar-search-button"]');
    if (btn && typeof btn.click === 'function') {
      btn.click();
      return;
    }
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true })
    );
  };

  const SEARCH_WRAP_ID = 'pl-lutris-search-wrap';
  const mountLutrisSearch = () => {
    const existingWrap = document.getElementById(SEARCH_WRAP_ID);
    const existing = document.getElementById(SEARCH_ID);
    if (!config.lutrisSearchBar) {
      if (existingWrap) existingWrap.remove();
      else if (existing) existing.remove();
      return;
    }
    const bar = document.querySelector('[class*="@container/titlebar"]');
    const toolbar = bar && bar.querySelector('[data-testid="pane-titlebar-toolbar"]');
    if (!bar || !toolbar) return;
    if (existingWrap && existingWrap.parentElement === bar && existing) return;
    if (existingWrap) existingWrap.remove();
    if (existing) existing.remove();

    const wrap = document.createElement('div');
    wrap.id = SEARCH_WRAP_ID;

    const btn = document.createElement('button');
    btn.id = SEARCH_ID;
    btn.type = 'button';
    btn.setAttribute('aria-label', '搜索对话、项目或命令');
    btn.setAttribute('title', '搜索对话、项目或命令 (Ctrl+K)');
    btn.innerHTML =
      '<svg class="pl-search-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">' +
      '<circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4L13.5 13.5"/>' +
      '</svg>' +
      '<span class="pl-search-label">搜索对话、项目或命令…</span>' +
      '<span class="pl-search-kbd">Ctrl+K</span>';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      triggerNativeSearch();
    });

    wrap.appendChild(btn);
    bar.insertBefore(wrap, toolbar);
    html.setAttribute('data-pl-has-search', 'on');
  };

  const tagSectionCarets = () => {
    const headers = document.querySelectorAll('[data-testid="section-header"] > div');
    for (const h of headers) {
      if (h.querySelector('.pl-sec-caret')) continue;
      // Avoid doubling if Antigravity already renders a chevron SVG first
      const firstSvg = h.querySelector(':scope > svg, :scope > button > svg');
      if (firstSvg) continue;
      const caret = document.createElement('span');
      caret.className = 'pl-sec-caret';
      caret.setAttribute('aria-hidden', 'true');
      h.insertBefore(caret, h.firstChild);
    }
  };

  const syncAll = () => {
    applyAttrs();
    mountLutrisSearch();
    tagSectionCarets();
    const searchMounted = Boolean(document.getElementById(SEARCH_ID));
    html.setAttribute('data-pl-has-search', searchMounted ? 'on' : 'off');
    // Tag the left HeaderBar back/forward button wrapper (avoid right-side duplicate sidebar-toggle)
    const leftCluster = document.querySelector('.agy-shell [data-testid="sidebar-split"] ~ div.absolute.left-0.top-0');
    const sbToggle = leftCluster && leftCluster.querySelector('[data-testid="sidebar-toggle"]');
    if (sbToggle && sbToggle.nextElementSibling && sbToggle.nextElementSibling.querySelectorAll('button').length === 2) {
      sbToggle.nextElementSibling.classList.add('pl-linked-nav');
    }
    // Track collapsed left sidebar so titlebar breadcrumb clears the left overlay buttons
    const sbPane = document.querySelector('[data-testid="sidebar-split"] > div:first-child');
    const sbWidth = sbPane ? sbPane.getBoundingClientRect().width : 0;
    const isCollapsed = sbWidth < 20;
    html.setAttribute('data-pl-sidebar-collapsed', isCollapsed ? 'on' : 'off');
    if (isCollapsed && leftCluster) {
      const rightEdge = Math.round(leftCluster.getBoundingClientRect().right);
      if (rightEdge > 40) {
        html.style.setProperty('--pl-titlebar-pad-left', `${rightEdge + 12}px`);
      }
    } else {
      html.style.removeProperty('--pl-titlebar-pad-left');
    }
  };

  syncAll();

  // Keep attributes and Lutris search bar synced across React re-renders & theme switches
  let rafPending = false;
  const scheduleSync = () => {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      syncAll();
    });
  };

  const observer = new MutationObserver(scheduleSync);
  observer.observe(html, { attributes: true, attributeFilter: ['data-ag-cs-theme', 'class'] });
  if (document.body) {
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
  }

  const teardown = (opts) => {
    observer.disconnect();
    const w = document.getElementById(SEARCH_WRAP_ID);
    if (w) w.remove();
    const s = document.getElementById(SEARCH_ID);
    if (s) s.remove();
    document.querySelectorAll('.pl-sec-caret').forEach((el) => el.remove());
    if (!(opts && opts.keepStyle)) {
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
      [
        'data-pantheon-lutris',
        'data-pl-mode',
        'data-pl-accent',
        'data-pl-tactile-hdr',
        'data-pl-recessed-sb',
        'data-pl-override-prism',
        'data-pl-fonts',
        'data-pl-has-search',
        'data-pl-sidebar-collapsed',
      ].forEach((a) => html.removeAttribute(a));
      html.style.removeProperty('--pl-titlebar-pad-left');
      document.querySelectorAll('.pl-linked-nav').forEach((el) => el.classList.remove('pl-linked-nav'));
    }
  };

  window[PREV_KEY] = { version: '1.0.0', config, sync: syncAll, teardown };
  return { applied: true, mode: detectMode(), searchMounted: Boolean(document.getElementById(SEARCH_ID)) };
})(typeof __PL_CONFIG__ !== 'undefined' ? __PL_CONFIG__ : {});

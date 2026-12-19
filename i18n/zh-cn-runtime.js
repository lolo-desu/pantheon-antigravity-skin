/*
 * Lightweight, reversible zh-CN UI localizer for Antigravity Hub
 * Dictionary credit: yiheng8023/antigravity-chinese (MIT License)
 * Skips code blocks, inputs, editors, user messages & agent responses so
 * technical content and conversations are never altered.
 */
(function initPantheonZhCN(dict, enabled) {
  const PREV_KEY = '__pantheonZhCN';
  if (window[PREV_KEY] && typeof window[PREV_KEY].teardown === 'function') {
    window[PREV_KEY].teardown();
  }
  if (!enabled || !dict || !dict.exact) {
    return { active: false };
  }

  const EXACT = dict.exact;
  const PATTERNS = Array.isArray(dict.patterns)
    ? dict.patterns
        .map((p) => {
          try {
            return { re: new RegExp(p.regex), rep: p.replacement };
          } catch (_) {
            return null;
          }
        })
        .filter(Boolean)
    : [];

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'KBD', 'SAMP',
    'SVG', 'PATH', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
    'CANVAS', 'VIDEO', 'AUDIO', 'IFRAME',
  ]);
  const SKIP_SELECTOR = [
    '[data-testid="agent-response"]',
    '[data-testid="user-message-content"]',
    '[data-testid="conversation-row-sidebar"]',
    '[contenteditable="true"]',
    '.monaco-editor',
    '.monaco-diff-editor',
    '.xterm',
    '.ProseMirror',
    '[data-pl-no-i18n="1"]',
    '[data-ag-no-i18n]',
  ].join(',');

  const EN_RE = /[A-Za-z]/;
  const ZH_RE = /[\u4e00-\u9fa5]/;
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const origTexts = new Map();
  const origAttrs = new Map();

  const shouldSkipEl = (el) => {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    // Allowlist worked-for/thought collapsible headers even though they sit inside agent-response
    if (el.closest && el.closest('[data-testid="worked-for-collapsible"]')) return false;
    if (el.closest && el.closest(SKIP_SELECTOR)) return true;
    return false;
  };

  const translateStr = (raw) => {
    if (!raw || !EN_RE.test(raw)) return null;
    // Skip strings that are already mostly localized Chinese
    const leadMatch = raw.match(/^\s*/);
    const trailMatch = raw.match(/\s*$/);
    const lead = leadMatch ? leadMatch[0] : '';
    const trail = trailMatch ? trailMatch[0] : '';
    const core = raw.slice(lead.length, raw.length - trail.length);
    if (!core || core.length > 260) return null;
    if (Object.prototype.hasOwnProperty.call(EXACT, core)) {
      const hit = EXACT[core];
      if (hit && hit !== core) return lead + hit + trail;
      return null;
    }
    if (ZH_RE.test(core)) return null;
    for (let i = 0; i < PATTERNS.length; i++) {
      const p = PATTERNS[i];
      if (p.re.test(core)) {
        const next = core.replace(p.re, p.rep);
        if (next && next !== core) return lead + next + trail;
      }
    }
    return null;
  };

  const processCombinedText = (el) => {
    if (!el || shouldSkipEl(el)) return false;
    const kids = el.childNodes;
    if (!kids || kids.length < 2 || kids.length > 8) return false;
    let combined = '';
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].nodeType !== 3) return false;
      combined += kids[i].nodeValue || '';
    }
    if (!combined || !EN_RE.test(combined)) return false;
    const out = translateStr(combined);
    if (!out || out === combined) return false;
    if (!origTexts.has(kids[0])) origTexts.set(kids[0], kids[0].nodeValue);
    kids[0].nodeValue = out;
    for (let i = 1; i < kids.length; i++) {
      if (!origTexts.has(kids[i])) origTexts.set(kids[i], kids[i].nodeValue);
      kids[i].nodeValue = '';
    }
    return true;
  };

  const processTextNode = (node) => {
    const parent = node.parentElement;
    if (!parent || shouldSkipEl(parent)) return;
    const cur = node.nodeValue;
    if (!cur || !EN_RE.test(cur)) return;
    const out = translateStr(cur);
    if (out && out !== cur) {
      if (!origTexts.has(node)) origTexts.set(node, cur);
      node.nodeValue = out;
    }
  };

  const processAttrs = (el) => {
    if (shouldSkipEl(el)) return;
    // Allow placeholder/aria-label translation on composer input & buttons
    for (let i = 0; i < ATTRS.length; i++) {
      const attr = ATTRS[i];
      const val = el.getAttribute && el.getAttribute(attr);
      if (!val || !EN_RE.test(val)) continue;
      const out = translateStr(val);
      if (out && out !== val) {
        let map = origAttrs.get(el);
        if (!map) {
          map = Object.create(null);
          origAttrs.set(el, map);
        }
        if (!(attr in map)) map[attr] = val;
        el.setAttribute(attr, out);
      }
    }
  };

  const processInputAttrs = (el) => {
    if (!el || !el.getAttribute) return;
    for (let i = 0; i < ATTRS.length; i++) {
      const attr = ATTRS[i];
      const val = el.getAttribute(attr);
      if (!val || !EN_RE.test(val)) continue;
      const out = translateStr(val);
      if (out && out !== val) {
        let map = origAttrs.get(el);
        if (!map) {
          map = Object.create(null);
          origAttrs.set(el, map);
        }
        if (!(attr in map)) map[attr] = val;
        el.setAttribute(attr, out);
      }
    }
  };

  const walk = (root) => {
    if (!root) return;
    if (root.nodeType === 3) {
      processTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (root.tagName === 'INPUT' || root.tagName === 'TEXTAREA') {
        processInputAttrs(root);
        return;
      }
      if (shouldSkipEl(root)) return;
      processAttrs(root);
      processCombinedText(root);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') {
            processInputAttrs(node);
            return NodeFilter.FILTER_REJECT;
          }
          if (shouldSkipEl(node)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let cur = walker.nextNode();
    while (cur) {
      if (cur.nodeType === 3) {
        processTextNode(cur);
      } else if (cur.nodeType === 1) {
        processAttrs(cur);
        processCombinedText(cur);
      }
      cur = walker.nextNode();
    }
  };

  walk(document.body);
  // Explicitly translate worked-for / thought collapsible headers inside agent-response
  const walkWorkedFor = (scope) => {
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll('[data-testid="worked-for-collapsible"]').forEach((el) => {
      walk(el);
    });
  };
  walkWorkedFor(document.body);

  let translating = false;
  const observer = new MutationObserver((mutations) => {
    if (translating) return;
    translating = true;
    try {
      const seen = new Set();
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === 'childList') {
          for (let j = 0; j < m.addedNodes.length; j++) {
            const n = m.addedNodes[j];
            if (n && n.isConnected && !seen.has(n)) {
              seen.add(n);
              walk(n);
              walkWorkedFor(n);
            }
          }
        } else if (m.type === 'characterData') {
          const t = m.target;
          if (t && t.isConnected && !seen.has(t)) {
            seen.add(t);
            walk(t);
          }
        } else if (m.type === 'attributes' && m.target && m.target.nodeType === 1) {
          if (m.target.isConnected) {
            if (m.target.tagName === 'INPUT' || m.target.tagName === 'TEXTAREA') processInputAttrs(m.target);
            else processAttrs(m.target);
          }
        }
      }
      // Discard mutations produced by our own translations so we never re-trigger
      observer.takeRecords();
    } finally {
      translating = false;
    }
  });

  if (document.body) {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
  }

  const teardown = () => {
    observer.disconnect();
    origTexts.forEach((orig, node) => {
      try {
        if (node.isConnected) node.nodeValue = orig;
      } catch (_) {}
    });
    origTexts.clear();
    origAttrs.forEach((map, el) => {
      try {
        if (!el.isConnected) return;
        for (const attr of Object.keys(map)) {
          el.setAttribute(attr, map[attr]);
        }
      } catch (_) {}
    });
    origAttrs.clear();
  };

  window[PREV_KEY] = { active: true, translatedCount: origTexts.size, teardown };
  return { active: true, translatedCount: origTexts.size };
})(typeof __PL_ZH_DICT__ !== 'undefined' ? __PL_ZH_DICT__ : null, typeof __PL_ZH_ENABLED__ !== 'undefined' ? __PL_ZH_ENABLED__ : false);

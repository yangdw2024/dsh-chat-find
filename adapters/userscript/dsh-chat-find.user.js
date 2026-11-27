// ==UserScript==
// @name         dsh-chat-find — Universal Ctrl+F for AI Chats
// @name:zh-CN   dsh-chat-find — AI 对话通用 Ctrl+F 检索增强
// @namespace    https://github.com/yangdw2024/dsh-chat-find
// @version      1.0.0
// @description  Non-destructive Ctrl+F search with regex, whole word, smart chat scope, expandable context list, live streaming sync, and minimap markers for DeepSeek Harness, Codex, Antigravity, ChatGPT, Claude, and more.
// @description:zh-CN 无损高亮的 AI 会话 Ctrl+F 查找增强：支持大小写/整词/正则、会话与全页作用域切换、上下文命中列表、流式输出自动同步与右侧进度刻度条。
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @match        https://claude.ai/*
// @match        https://chat.deepseek.com/*
// @match        https://gemini.google.com/*
// @match        https://aistudio.google.com/*
// @match        http://127.0.0.1:*/*
// @match        http://localhost:*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';
  if (window.__CHAT_FIND_INSTALLED__) return;
  window.__CHAT_FIND_INSTALLED__ = true;

function createChatFindRuntime() {
  // --- core/search-engine.js ---
// Core search engine: pure pattern compiler + DOM TreeWalker block-aware matcher.

const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'CAPTION', 'DD', 'DETAILS',
  'DIALOG', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER',
  'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HGROUP', 'HR',
  'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE',
  'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
]);

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'INPUT', 'SELECT',
  'OPTION', 'SVG', 'CANVAS', 'AUDIO', 'VIDEO', 'IFRAME', 'OBJECT', 'EMBED',
]);

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilePattern(query, options = {}) {
  if (!query || typeof query !== 'string') {
    return { regex: null, error: null };
  }
  const caseSensitive = Boolean(options.caseSensitive);
  const wholeWord = Boolean(options.wholeWord);
  const isRegex = Boolean(options.regex);
  const flags = caseSensitive ? 'g' : 'gi';

  let source = isRegex ? query : escapeRegExp(query);
  if (wholeWord && !isRegex) {
    const startWord = /^[A-Za-z0-9_]/.test(query);
    const endWord = /[A-Za-z0-9_]$/.test(query);
    source = `${startWord ? '\\b' : ''}${source}${endWord ? '\\b' : ''}`;
  } else if (wholeWord && isRegex) {
    source = `\\b(?:${source})\\b`;
  }

  try {
    const regex = new RegExp(source, flags);
    return { regex, error: null };
  } catch (err) {
    return { regex: null, error: err instanceof Error ? err.message : String(err) };
  }
}

function findMatchesInText(text, regex, maxRemaining = 2000) {
  if (!text || !regex || maxRemaining <= 0) return { hits: [], truncated: false };
  regex.lastIndex = 0;
  const hits = [];
  let truncated = false;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const len = match[0].length;
    if (len === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > text.length) break;
      continue;
    }
    if (hits.length >= maxRemaining) {
      truncated = true;
      break;
    }
    hits.push({
      start: match.index,
      end: match.index + len,
      text: match[0],
    });
  }
  return { hits, truncated };
}

function buildContextSnippet(fullText, start, end, radius = 28) {
  const clean = (s) => s.replace(/\s+/g, ' ');
  const beforeRaw = fullText.slice(Math.max(0, start - radius), start);
  const afterRaw = fullText.slice(end, Math.min(fullText.length, end + radius));
  const before = (start > radius ? '…' : '') + clean(beforeRaw);
  const after = clean(afterRaw) + (end + radius < fullText.length ? '…' : '');
  return { before, after };
}

function getBlockAncestor(node, stopRoot) {
  let cur = node.parentElement;
  while (cur && cur !== stopRoot) {
    if (BLOCK_TAGS.has(cur.tagName)) return cur;
    cur = cur.parentElement;
  }
  return stopRoot;
}

function isElementSkipped(el, excludeSelector) {
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
  if (excludeSelector && el.closest(excludeSelector)) return true;
  if (el.offsetParent === null) {
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return true;
    if (style && style.position !== 'fixed' && style.position !== 'sticky') {
      if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return true;
    }
  }
  return false;
}

function resolveOffset(segments, targetOffset) {
  // Binary search over segments [{ node, start, end }]
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (targetOffset < seg.start) {
      hi = mid - 1;
    } else if (targetOffset >= seg.end) {
      lo = mid + 1;
    } else {
      return { node: seg.node, offset: targetOffset - seg.start };
    }
  }
  const last = segments[segments.length - 1];
  return { node: last.node, offset: last.end - last.start };
}

function resolveEndOffset(segments, targetEnd) {
  // End offset is exclusive, so targetEnd === seg.end maps to end of seg.node
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (targetEnd <= seg.start) {
      hi = mid - 1;
    } else if (targetEnd > seg.end) {
      lo = mid + 1;
    } else {
      return { node: seg.node, offset: targetEnd - seg.start };
    }
  }
  const last = segments[segments.length - 1];
  return { node: last.node, offset: last.end - last.start };
}

function searchDOM(roots, query, options = {}) {
  const maxMatches = options.maxMatches ?? 2000;
  const excludeSelectors = options.excludeSelectors ?? ['[data-chat-find-host]'];
  const excludeSelector = excludeSelectors.filter(Boolean).join(', ');
  const { regex, error } = compilePattern(query, options);

  if (error) {
    return { matches: [], truncated: false, error };
  }
  if (!regex || !roots || roots.length === 0) {
    return { matches: [], truncated: false, error: null };
  }

  const blockMap = new Map();
  const blockOrder = [];

  for (const root of roots) {
    if (!root || !root.isConnected) continue;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) {
          // Keep single spaces between inline elements inside a block if non-empty
          if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        }
        const parent = node.parentElement;
        if (!parent || isElementSkipped(parent, excludeSelector)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let textNode;
    while ((textNode = walker.nextNode())) {
      const blockEl = getBlockAncestor(textNode, root);
      let entry = blockMap.get(blockEl);
      if (!entry) {
        entry = { blockEl, text: '', segments: [] };
        blockMap.set(blockEl, entry);
        blockOrder.push(entry);
      }
      const val = textNode.nodeValue || '';
      const start = entry.text.length;
      const end = start + val.length;
      entry.text += val;
      entry.segments.push({ node: textNode, start, end });
    }
  }

  const matches = [];
  let truncated = false;

  for (const entry of blockOrder) {
    if (matches.length >= maxMatches) {
      truncated = true;
      break;
    }
    const remaining = maxMatches - matches.length;
    const { hits, truncated: blockTruncated } = findMatchesInText(entry.text, regex, remaining);
    if (blockTruncated) truncated = true;

    for (const hit of hits) {
      const startPos = resolveOffset(entry.segments, hit.start);
      const endPos = resolveEndOffset(entry.segments, hit.end);
      try {
        const range = document.createRange();
        range.setStart(startPos.node, startPos.offset);
        range.setEnd(endPos.node, endPos.offset);
        const snippet = buildContextSnippet(entry.text, hit.start, hit.end, 28);
        matches.push({
          index: matches.length,
          range,
          text: hit.text,
          before: snippet.before,
          after: snippet.after,
          blockEl: entry.blockEl,
        });
      } catch {
        // Ignore stale or invalid DOM range
      }
    }
  }

  return { matches, truncated, error: null };
}

  // --- core/highlighter.js ---
// Non-destructive highlighter using CSS Custom Highlight API with graceful fallback.

const HIGHLIGHT_ALL = 'chat-find-all';
const HIGHLIGHT_ACTIVE = 'chat-find-active';
const STYLE_ATTR = 'data-chat-find-style';

const HIGHLIGHT_CSS = `
::highlight(${HIGHLIGHT_ALL}) {
  background-color: rgba(250, 204, 21, 0.36);
  color: inherit;
}
::highlight(${HIGHLIGHT_ACTIVE}) {
  background-color: rgba(249, 115, 22, 0.78);
  color: #ffffff;
}
`;

function createHighlighter() {
  let styleEl = null;

  function supportsCustomHighlight() {
    return (
      typeof CSS !== 'undefined' &&
      CSS &&
      typeof CSS.highlights !== 'undefined' &&
      typeof Highlight === 'function'
    );
  }

  function ensureStyle() {
    if (styleEl && styleEl.isConnected) return;
    if (typeof document === 'undefined' || !document.head) return;
    const existing = document.head.querySelector(`style[${STYLE_ATTR}]`);
    if (existing) {
      styleEl = existing;
      return;
    }
    styleEl = document.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, 'true');
    styleEl.textContent = HIGHLIGHT_CSS;
    document.head.appendChild(styleEl);
  }

  function apply(matches, activeIndex) {
    if (!supportsCustomHighlight()) return false;
    ensureStyle();
    if (!matches || matches.length === 0) {
      CSS.highlights.delete(HIGHLIGHT_ALL);
      CSS.highlights.delete(HIGHLIGHT_ACTIVE);
      return true;
    }

    const validRanges = [];
    for (const m of matches) {
      if (m && m.range && m.range.startContainer && m.range.startContainer.isConnected) {
        validRanges.push(m.range);
      }
    }

    if (validRanges.length === 0) {
      CSS.highlights.delete(HIGHLIGHT_ALL);
      CSS.highlights.delete(HIGHLIGHT_ACTIVE);
      return true;
    }

    try {
      CSS.highlights.set(HIGHLIGHT_ALL, new Highlight(...validRanges));
      const active = matches[activeIndex];
      if (active && active.range && active.range.startContainer && active.range.startContainer.isConnected) {
        CSS.highlights.set(HIGHLIGHT_ACTIVE, new Highlight(active.range));
      } else {
        CSS.highlights.delete(HIGHLIGHT_ACTIVE);
      }
      return true;
    } catch {
      return false;
    }
  }

  function scrollToMatch(match, scrollContainer) {
    if (!match || !match.range) return;
    const { range } = match;
    if (!range.startContainer || !range.startContainer.isConnected) return;

    try {
      const rect = range.getBoundingClientRect();
      if (scrollContainer && scrollContainer !== document.body && scrollContainer !== document.documentElement) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const targetTop =
          scrollContainer.scrollTop +
          (rect.top - containerRect.top) -
          scrollContainer.clientHeight * 0.38;
        scrollContainer.scrollTo({
          top: Math.max(0, targetTop),
          behavior: 'smooth',
        });
      } else {
        const anchor = range.startContainer.parentElement || match.blockEl;
        if (anchor && typeof anchor.scrollIntoView === 'function') {
          anchor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
        }
      }
    } catch {
      // Fallback: ignore scroll error on detached nodes
    }

    // Fallback selection flash only when CSS Custom Highlight API is unavailable
    if (!supportsCustomHighlight()) {
      try {
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range.cloneRange());
        }
      } catch {
        // Ignore selection errors
      }
    }
  }

  function clear() {
    if (supportsCustomHighlight()) {
      try {
        CSS.highlights.delete(HIGHLIGHT_ALL);
        CSS.highlights.delete(HIGHLIGHT_ACTIVE);
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  function dispose() {
    clear();
    if (styleEl && styleEl.parentNode) {
      styleEl.parentNode.removeChild(styleEl);
    }
    styleEl = null;
  }

  return {
    supportsCustomHighlight,
    apply,
    scrollToMatch,
    clear,
    dispose,
  };
}

  // --- core/scope-resolver.js ---
// Smart scope resolver: identifies conversation container in DSH, Codex, Antigravity, and generic web apps.

const CHAT_SELECTORS = [
  '[data-conversation-scroll]',
  '[data-conversation-content]',
  '[data-testid="conversation-turns"]',
  '[data-testid="conversation-panel"]',
  'main [role="log"]',
  'main',
  '[role="main"]',
  '.conversation-container',
  '.chat-messages',
];

function isScrollable(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  try {
    const style = getComputedStyle(el);
    const overflowY = style.overflowY;
    return (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      el.scrollHeight > el.clientHeight + 4
    );
  } catch {
    return false;
  }
}

function findScrollContainer(el) {
  if (!el) return null;
  if (isScrollable(el)) return el;
  let cur = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (isScrollable(cur)) return cur;
    cur = cur.parentElement;
  }
  return el.scrollHeight > el.clientHeight ? el : null;
}

function detectSessionKey() {
  const conv = document.querySelector('[data-conversation-session]');
  if (conv) {
    return conv.getAttribute('data-conversation-session') || '';
  }
  return `${location.pathname}${location.search}${location.hash}`;
}

function resolveScope(scopeMode = 'chat', adapterHint = 'generic') {
  const baseExclude = ['[data-chat-find-host]'];
  const sessionKey = detectSessionKey();

  if (scopeMode === 'page') {
    return {
      roots: document.body ? [document.body] : [],
      scrollContainer: findScrollContainer(document.querySelector('[data-conversation-scroll]')) || document.scrollingElement || document.documentElement,
      excludeSelectors: baseExclude,
      sessionKey,
      resolvedAs: 'page',
    };
  }

  // Chat scope: prioritize DSH conversation scroll container
  if (adapterHint === 'dsh') {
    const dshScroll = document.querySelector('[data-conversation-scroll]');
    if (dshScroll) {
      return {
        roots: [dshScroll],
        scrollContainer: dshScroll,
        excludeSelectors: [...baseExclude, '[data-composer-seat]', '[data-conversation-region="composer"]'],
        sessionKey,
        resolvedAs: 'chat',
      };
    }
  }

  for (const selector of CHAT_SELECTORS) {
    const candidate = document.querySelector(selector);
    if (candidate && candidate.innerText && candidate.innerText.trim().length > 0) {
      return {
        roots: [candidate],
        scrollContainer: findScrollContainer(candidate) || document.scrollingElement || document.documentElement,
        excludeSelectors: [
          ...baseExclude,
          '[data-composer-seat]',
          '[data-conversation-region="composer"]',
          'nav',
          'aside',
          'form',
          '[contenteditable="true"]',
        ],
        sessionKey,
        resolvedAs: 'chat',
      };
    }
  }

  // Fallback to full page when no conversation container is mounted (e.g., Settings / Plugins view)
  return {
    roots: document.body ? [document.body] : [],
    scrollContainer: document.scrollingElement || document.documentElement,
    excludeSelectors: baseExclude,
    sessionKey,
    resolvedAs: 'page',
  };
}

  // --- core/live-observer.js ---
// Debounced MutationObserver for streaming output and session switches.

function createLiveObserver(onChange, debounceMs = 250) {
  let observer = null;
  let timer = null;
  let running = false;

  function isOwnMutation(record) {
    const target = record.target;
    if (target instanceof Element) {
      if (target.closest('[data-chat-find-host]') || target.hasAttribute('data-chat-find-style')) {
        return true;
      }
    } else if (target && target.parentElement) {
      if (target.parentElement.closest('[data-chat-find-host]')) {
        return true;
      }
    }
    return false;
  }

  function schedule() {
    if (!running) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (running) onChange();
    }, debounceMs);
  }

  function start(targetEl) {
    stop();
    if (typeof MutationObserver === 'undefined') return;
    const root = targetEl || document.body;
    if (!root) return;
    running = true;
    observer = new MutationObserver((records) => {
      for (const rec of records) {
        if (!isOwnMutation(rec)) {
          schedule();
          break;
        }
      }
    });
    try {
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['data-conversation-session'],
      });
    } catch {
      running = false;
    }
  }

  function stop() {
    running = false;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  return {
    start,
    stop,
    isRunning: () => running,
  };
}

  // --- core/minimap-markers.js ---
// Computes normalized vertical marker positions for the right-edge minimap scrollbar track.

function computeMinimapMarkers(matches, activeIndex, scrollContainer, maxMarkers = 200) {
  if (!matches || matches.length === 0) return [];

  const isDocScroll =
    !scrollContainer ||
    scrollContainer === document.body ||
    scrollContainer === document.documentElement;

  const containerRect = isDocScroll
    ? { top: 0, height: window.innerHeight || 1 }
    : scrollContainer.getBoundingClientRect();

  const scrollTop = isDocScroll
    ? window.scrollY || document.documentElement.scrollTop || 0
    : scrollContainer.scrollTop;

  const scrollHeight = Math.max(
    1,
    isDocScroll
      ? document.documentElement.scrollHeight || document.body.scrollHeight || 1
      : scrollContainer.scrollHeight
  );

  const raw = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    if (!m || !m.range || !m.range.startContainer || !m.range.startContainer.isConnected) continue;
    try {
      const rect = m.range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0 && rect.top === 0) continue;
      const absTop = isDocScroll
        ? rect.top + scrollTop
        : rect.top - containerRect.top + scrollTop;
      const ratio = Math.min(1, Math.max(0, absTop / scrollHeight));
      raw.push({ index: i, ratio, active: i === activeIndex });
    } catch {
      // Skip detached ranges
    }
  }

  if (raw.length <= maxMarkers) return raw;

  // Bucket into maxMarkers slots while preserving active marker
  const buckets = new Map();
  let activeMarker = null;
  for (const item of raw) {
    if (item.active) {
      activeMarker = item;
      continue;
    }
    const bucket = Math.round(item.ratio * (maxMarkers - 1));
    if (!buckets.has(bucket)) {
      buckets.set(bucket, item);
    }
  }
  const result = Array.from(buckets.values());
  if (activeMarker) result.push(activeMarker);
  return result;
}

  // --- core/overlay-ui.js ---
// Shadow DOM floating search bar, expandable context hit list, and right-edge minimap markers.

const LOCALES = {
  zh: {
    placeholder: '在当前会话中查找…',
    placeholderPage: '在当前页面中查找…',
    caseSensitive: '区分大小写 (Alt+C)',
    wholeWord: '全词匹配 (Alt+W)',
    regex: '正则表达式 (Alt+R)',
    scopeChat: '会话',
    scopePage: '全页',
    scopeChatTitle: '当前仅搜索会话区，点击切换为全页搜索',
    scopePageTitle: '当前搜索整个页面，点击切换为仅搜会话区',
    prev: '上一个 (Shift+Enter)',
    next: '下一个 (Enter)',
    close: '关闭 (Esc)',
    listToggle: '展开/收起命中列表',
    noResults: '无结果',
    emptyList: '没有找到匹配内容',
    regexError: '正则表达式无效',
    truncatedHint: '结果较多，仅展示前 {n} 条',
  },
  en: {
    placeholder: 'Find in conversation…',
    placeholderPage: 'Find in page…',
    caseSensitive: 'Match case (Alt+C)',
    wholeWord: 'Whole word (Alt+W)',
    regex: 'Regular expression (Alt+R)',
    scopeChat: 'Chat',
    scopePage: 'Page',
    scopeChatTitle: 'Searching conversation only. Click to search full page.',
    scopePageTitle: 'Searching full page. Click to search conversation only.',
    prev: 'Previous match (Shift+Enter)',
    next: 'Next match (Enter)',
    close: 'Close (Esc)',
    listToggle: 'Toggle match list',
    noResults: 'No results',
    emptyList: 'No matches found',
    regexError: 'Invalid regular expression',
    truncatedHint: 'Showing first {n} matches',
  },
};

function getMessages(lang) {
  if (typeof lang === 'string' && lang.toLowerCase().startsWith('zh')) return LOCALES.zh;
  return LOCALES.en;
}

const SHADOW_CSS = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
  --cf-bg: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base, #ffffff));
  --cf-bg-subtle: var(--dsw-alias-bg-subtle, rgba(0, 0, 0, 0.04));
  --cf-bg-hover: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.07));
  --cf-text: var(--dsw-alias-text-primary, #1f2329);
  --cf-text-muted: var(--dsw-alias-text-secondary, #646a73);
  --cf-border: var(--dsw-alias-border-subtle, rgba(15, 23, 42, 0.14));
  --cf-accent: var(--dsw-alias-brand-primary, #3b82f6);
  --cf-accent-soft: rgba(59, 130, 246, 0.14);
  --cf-danger: #dc2626;
  --cf-danger-bg: rgba(220, 38, 38, 0.1);
  --cf-shadow: 0 8px 28px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08);
  --cf-marker: rgba(245, 158, 11, 0.72);
  --cf-marker-active: #ea580c;
}

@media (prefers-color-scheme: dark) {
  :host {
    --cf-bg: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base, #1e2026));
    --cf-bg-subtle: var(--dsw-alias-bg-subtle, rgba(255, 255, 255, 0.07));
    --cf-bg-hover: var(--dsw-alias-bg-hover, rgba(255, 255, 255, 0.12));
    --cf-text: var(--dsw-alias-text-primary, #e5e7eb);
    --cf-text-muted: var(--dsw-alias-text-secondary, #9ca3af);
    --cf-border: var(--dsw-alias-border-subtle, rgba(255, 255, 255, 0.14));
    --cf-shadow: 0 10px 30px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.3);
  }
}

* {
  box-sizing: border-box;
}

.cf-panel {
  position: fixed;
  top: 52px;
  right: 22px;
  z-index: 2147483640;
  width: min(468px, calc(100vw - 32px));
  background: var(--cf-bg);
  color: var(--cf-text);
  border: 1px solid var(--cf-border);
  border-radius: 12px;
  box-shadow: var(--cf-shadow);
  pointer-events: auto;
  display: none;
  flex-direction: column;
  overflow: hidden;
  backdrop-filter: blur(12px);
}

.cf-panel[data-open="true"] {
  display: flex;
}

.cf-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
}

.cf-input-wrap {
  position: relative;
  flex: 1 1 auto;
  min-width: 110px;
  display: flex;
  align-items: center;
  background: var(--cf-bg-subtle);
  border: 1px solid transparent;
  border-radius: 8px;
  padding: 0 8px;
  height: 30px;
  transition: border-color 0.15s ease;
}

.cf-input-wrap:focus-within {
  border-color: var(--cf-accent);
}

.cf-input-wrap[data-error="true"] {
  border-color: var(--cf-danger);
  background: var(--cf-danger-bg);
}

.cf-icon-search {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  color: var(--cf-text-muted);
  margin-right: 6px;
}

.cf-input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: var(--cf-text);
  font-size: 13px;
  line-height: 1.4;
  font-family: inherit;
}

.cf-input::placeholder {
  color: var(--cf-text-muted);
}

.cf-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: var(--cf-text-muted);
  border-radius: 6px;
  height: 26px;
  min-width: 26px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
  font-family: inherit;
}

.cf-btn:hover {
  background: var(--cf-bg-hover);
  color: var(--cf-text);
}

.cf-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.cf-btn[data-active="true"] {
  background: var(--cf-accent-soft);
  color: var(--cf-accent);
  border-color: rgba(59, 130, 246, 0.35);
}

.cf-btn-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  letter-spacing: -0.02em;
}

.cf-btn-scope {
  font-size: 11px;
  padding: 0 6px;
  border-color: var(--cf-border);
  white-space: nowrap;
}

.cf-count-btn {
  font-size: 11.5px;
  padding: 0 6px;
  color: var(--cf-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  gap: 2px;
}

.cf-count-btn[data-has-hits="true"] {
  color: var(--cf-text);
}

.cf-sep {
  width: 1px;
  height: 16px;
  background: var(--cf-border);
  margin: 0 1px;
  flex: 0 0 auto;
}

.cf-error {
  display: none;
  padding: 4px 10px 6px;
  font-size: 11.5px;
  color: var(--cf-danger);
  border-top: 1px solid var(--cf-border);
  background: var(--cf-danger-bg);
}

.cf-error[data-visible="true"] {
  display: block;
}

.cf-list-wrap {
  display: none;
  flex-direction: column;
  border-top: 1px solid var(--cf-border);
  max-height: 280px;
  overflow-y: auto;
}

.cf-list-wrap[data-expanded="true"] {
  display: flex;
}

.cf-list-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 10px;
  border: none;
  background: transparent;
  color: var(--cf-text);
  text-align: left;
  cursor: pointer;
  font-size: 12px;
  line-height: 1.45;
  width: 100%;
  font-family: inherit;
  border-bottom: 1px solid rgba(128, 128, 128, 0.08);
}

.cf-list-item:last-child {
  border-bottom: none;
}

.cf-list-item:hover {
  background: var(--cf-bg-hover);
}

.cf-list-item[data-active="true"] {
  background: var(--cf-accent-soft);
}

.cf-item-num {
  flex: 0 0 auto;
  min-width: 24px;
  font-size: 11px;
  color: var(--cf-text-muted);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.cf-item-snippet {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--cf-text-muted);
}

.cf-item-hit {
  background: rgba(250, 204, 21, 0.42);
  color: var(--cf-text);
  border-radius: 3px;
  padding: 0 2px;
  font-weight: 600;
}

.cf-list-empty {
  padding: 14px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--cf-text-muted);
}

.cf-list-note {
  padding: 5px 10px;
  font-size: 11px;
  color: var(--cf-text-muted);
  background: var(--cf-bg-subtle);
  text-align: center;
}

.cf-minimap {
  position: fixed;
  top: 56px;
  bottom: 24px;
  right: 2px;
  width: 10px;
  z-index: 2147483639;
  pointer-events: none;
  display: none;
}

.cf-minimap[data-visible="true"] {
  display: block;
}

.cf-marker {
  position: absolute;
  right: 1px;
  width: 6px;
  height: 3px;
  border-radius: 2px;
  background: var(--cf-marker);
  pointer-events: auto;
  cursor: pointer;
  transform: translateY(-50%);
  transition: width 0.1s ease, background-color 0.1s ease;
}

.cf-marker:hover {
  width: 9px;
}

.cf-marker[data-active="true"] {
  width: 9px;
  height: 4px;
  background: var(--cf-marker-active);
  z-index: 2;
}
`;

function createOverlayUI(callbacks, initialLocale = 'zh') {
  let hostEl = null;
  let shadow = null;
  let lang = initialLocale;
  let expanded = false;

  // DOM refs inside shadow root
  let panelEl = null;
  let inputWrapEl = null;
  let inputEl = null;
  let btnCase = null;
  let btnWord = null;
  let btnRegex = null;
  let btnScope = null;
  let btnCount = null;
  let btnPrev = null;
  let btnNext = null;
  let btnClose = null;
  let errorEl = null;
  let listWrapEl = null;
  let minimapEl = null;

  function buildDOM() {
    hostEl = document.createElement('div');
    hostEl.setAttribute('data-chat-find-host', 'true');
    hostEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483639;';
    shadow = hostEl.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = SHADOW_CSS;
    shadow.appendChild(style);

    panelEl = document.createElement('div');
    panelEl.className = 'cf-panel';
    panelEl.setAttribute('role', 'dialog');
    panelEl.setAttribute('aria-label', 'Find in conversation');

    const bar = document.createElement('div');
    bar.className = 'cf-bar';

    inputWrapEl = document.createElement('div');
    inputWrapEl.className = 'cf-input-wrap';
    inputWrapEl.innerHTML = `<svg class="cf-icon-search" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>`;

    inputEl = document.createElement('input');
    inputEl.className = 'cf-input';
    inputEl.type = 'text';
    inputEl.spellcheck = false;
    inputEl.autocomplete = 'off';
    inputWrapEl.appendChild(inputEl);

    btnCase = document.createElement('button');
    btnCase.type = 'button';
    btnCase.className = 'cf-btn cf-btn-mono';
    btnCase.textContent = 'Aa';

    btnWord = document.createElement('button');
    btnWord.type = 'button';
    btnWord.className = 'cf-btn cf-btn-mono';
    btnWord.textContent = '\\b';

    btnRegex = document.createElement('button');
    btnRegex.type = 'button';
    btnRegex.className = 'cf-btn cf-btn-mono';
    btnRegex.textContent = '.*';

    btnScope = document.createElement('button');
    btnScope.type = 'button';
    btnScope.className = 'cf-btn cf-btn-scope';

    const sep1 = document.createElement('span');
    sep1.className = 'cf-sep';

    btnCount = document.createElement('button');
    btnCount.type = 'button';
    btnCount.className = 'cf-btn cf-count-btn';
    btnCount.textContent = '0 / 0';

    btnPrev = document.createElement('button');
    btnPrev.type = 'button';
    btnPrev.className = 'cf-btn';
    btnPrev.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10l4-4 4 4"/></svg>`;

    btnNext = document.createElement('button');
    btnNext.type = 'button';
    btnNext.className = 'cf-btn';
    btnNext.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>`;

    btnClose = document.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'cf-btn';
    btnClose.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;

    bar.append(
      inputWrapEl,
      btnCase,
      btnWord,
      btnRegex,
      btnScope,
      sep1,
      btnCount,
      btnPrev,
      btnNext,
      btnClose
    );

    errorEl = document.createElement('div');
    errorEl.className = 'cf-error';

    listWrapEl = document.createElement('div');
    listWrapEl.className = 'cf-list-wrap';

    panelEl.append(bar, errorEl, listWrapEl);

    minimapEl = document.createElement('div');
    minimapEl.className = 'cf-minimap';

    shadow.append(panelEl, minimapEl);

    // Wire events
    inputEl.addEventListener('input', () => {
      callbacks.onQueryChange(inputEl.value);
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) callbacks.onPrev();
        else callbacks.onNext();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onClose();
      } else if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'c') { e.preventDefault(); callbacks.onToggleOption('caseSensitive'); }
        else if (k === 'w') { e.preventDefault(); callbacks.onToggleOption('wholeWord'); }
        else if (k === 'r') { e.preventDefault(); callbacks.onToggleOption('regex'); }
      }
    });

    btnCase.addEventListener('click', () => callbacks.onToggleOption('caseSensitive'));
    btnWord.addEventListener('click', () => callbacks.onToggleOption('wholeWord'));
    btnRegex.addEventListener('click', () => callbacks.onToggleOption('regex'));
    btnScope.addEventListener('click', () => callbacks.onToggleScope());
    btnCount.addEventListener('click', () => {
      expanded = !expanded;
      listWrapEl.setAttribute('data-expanded', String(expanded));
      callbacks.onExpandChange(expanded);
    });
    btnPrev.addEventListener('click', () => callbacks.onPrev());
    btnNext.addEventListener('click', () => callbacks.onNext());
    btnClose.addEventListener('click', () => callbacks.onClose());

    applyLocaleStrings('chat');
  }

  function applyLocaleStrings(scopeMode) {
    if (!inputEl) return;
    const t = getMessages(lang);
    inputEl.placeholder = scopeMode === 'page' ? t.placeholderPage : t.placeholder;
    btnCase.title = t.caseSensitive;
    btnWord.title = t.wholeWord;
    btnRegex.title = t.regex;
    btnScope.textContent = scopeMode === 'page' ? t.scopePage : t.scopeChat;
    btnScope.title = scopeMode === 'page' ? t.scopePageTitle : t.scopeChatTitle;
    btnCount.title = t.listToggle;
    btnPrev.title = t.prev;
    btnNext.title = t.next;
    btnClose.title = t.close;
  }

  function mount(parentContainer) {
    if (!hostEl) buildDOM();
    const target = parentContainer || document.body;
    if (target && hostEl.parentNode !== target) {
      target.appendChild(hostEl);
    }
    return hostEl;
  }

  function render(state) {
    if (!panelEl) return;
    const t = getMessages(lang);
    panelEl.setAttribute('data-open', String(state.open));

    if (inputEl.value !== state.query) {
      inputEl.value = state.query;
    }

    btnCase.setAttribute('data-active', String(state.caseSensitive));
    btnWord.setAttribute('data-active', String(state.wholeWord));
    btnRegex.setAttribute('data-active', String(state.regex));
    btnScope.setAttribute('data-active', String(state.scope === 'page'));
    applyLocaleStrings(state.scope);

    // Error state
    const hasError = Boolean(state.error);
    inputWrapEl.setAttribute('data-error', String(hasError));
    errorEl.setAttribute('data-visible', String(hasError));
    errorEl.textContent = hasError ? `${t.regexError}: ${state.error}` : '';

    // Count & navigation buttons
    const total = state.matches.length;
    const hasHits = total > 0;
    const totalLabel = state.truncated ? `${total}+` : `${total}`;
    const caret = expanded ? ' ▴' : ' ▾';
    if (!state.query) {
      btnCount.textContent = `0 / 0`;
    } else if (!hasHits) {
      btnCount.textContent = t.noResults;
    } else {
      btnCount.textContent = `${state.activeIndex + 1} / ${totalLabel}${caret}`;
    }
    btnCount.setAttribute('data-has-hits', String(hasHits));
    btnPrev.disabled = !hasHits;
    btnNext.disabled = !hasHits;

    // Expandable hit list
    listWrapEl.setAttribute('data-expanded', String(state.open && expanded && Boolean(state.query)));
    if (state.open && expanded && state.query) {
      renderHitList(state, t);
    }

    // Minimap markers
    renderMinimap(state);
  }

  function renderHitList(state, t) {
    listWrapEl.textContent = '';
    if (state.matches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cf-list-empty';
      empty.textContent = t.emptyList;
      listWrapEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    const limit = Math.min(state.matches.length, 300);
    for (let i = 0; i < limit; i++) {
      const m = state.matches[i];
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'cf-list-item';
      item.setAttribute('data-active', String(i === state.activeIndex));

      const num = document.createElement('span');
      num.className = 'cf-item-num';
      num.textContent = String(i + 1);

      const snippet = document.createElement('span');
      snippet.className = 'cf-item-snippet';
      if (m.before) snippet.appendChild(document.createTextNode(m.before));
      const hit = document.createElement('span');
      hit.className = 'cf-item-hit';
      hit.textContent = m.text;
      snippet.appendChild(hit);
      if (m.after) snippet.appendChild(document.createTextNode(m.after));

      item.append(num, snippet);
      item.addEventListener('click', () => callbacks.onJumpTo(i));
      frag.appendChild(item);
    }

    if (state.matches.length > limit || state.truncated) {
      const note = document.createElement('div');
      note.className = 'cf-list-note';
      note.textContent = t.truncatedHint.replace('{n}', String(limit));
      frag.appendChild(note);
    }

    listWrapEl.appendChild(frag);

    // Keep active item visible inside dropdown
    const activeItem = listWrapEl.querySelector('.cf-list-item[data-active="true"]');
    if (activeItem && typeof activeItem.scrollIntoView === 'function') {
      activeItem.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderMinimap(state) {
    if (!minimapEl) return;
    const markers = state.markers || [];
    const visible = state.open && markers.length > 0;
    minimapEl.setAttribute('data-visible', String(visible));
    minimapEl.textContent = '';
    if (!visible) return;

    const frag = document.createDocumentFragment();
    for (const mk of markers) {
      const dot = document.createElement('div');
      dot.className = 'cf-marker';
      dot.style.top = `${(mk.ratio * 100).toFixed(2)}%`;
      if (mk.active) dot.setAttribute('data-active', 'true');
      dot.addEventListener('click', () => callbacks.onJumpTo(mk.index));
      frag.appendChild(dot);
    }
    minimapEl.appendChild(frag);
  }

  function focusInput(selectAll = true) {
    if (!inputEl) return;
    requestAnimationFrame(() => {
      try {
        inputEl.focus({ preventScroll: true });
        if (selectAll) inputEl.select();
      } catch {
        // Ignore focus errors
      }
    });
  }

  function setLocale(nextLang) {
    lang = nextLang || 'en';
  }

  function setExpanded(value) {
    expanded = Boolean(value);
  }

  function dispose() {
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
    }
    hostEl = null;
    shadow = null;
    panelEl = null;
  }

  return {
    mount,
    render,
    focusInput,
    setLocale,
    setExpanded,
    dispose,
    getHostElement: () => hostEl,
  };
}

  // --- core/index.js ---
// Unified ChatFind controller coordinating search, highlighting, scope, live sync, minimap, and UI.







function createChatFindController(options = {}) {
  const adapterHint = options.adapterHint || 'generic';
  const initialLocale = options.locale || (typeof navigator !== 'undefined' ? navigator.language : 'en');
  const maxMatches = options.maxMatches ?? 2000;

  const highlighter = createHighlighter();

  const state = {
    open: false,
    query: '',
    caseSensitive: false,
    wholeWord: false,
    regex: false,
    scope: 'chat',
    matches: [],
    truncated: false,
    error: null,
    activeIndex: -1,
    markers: [],
  };

  let lastFocusEl = null;
  let currentScrollContainer = null;
  let lastSessionKey = '';
  let resizeTimer = null;
  let disposed = false;

  const ui = createOverlayUI(
    {
      onQueryChange(nextQuery) {
        state.query = nextQuery;
        runSearch({ scrollToActive: true, resetIndex: true });
      },
      onToggleOption(key) {
        state[key] = !state[key];
        runSearch({ scrollToActive: true, resetIndex: true });
      },
      onToggleScope() {
        state.scope = state.scope === 'chat' ? 'page' : 'chat';
        runSearch({ scrollToActive: true, resetIndex: true });
      },
      onNext() {
        next();
      },
      onPrev() {
        prev();
      },
      onJumpTo(index) {
        jumpTo(index);
      },
      onExpandChange() {
        ui.render(state);
      },
      onClose() {
        close();
      },
    },
    initialLocale
  );

  const liveObserver = createLiveObserver(() => {
    if (!state.open || !state.query) return;
    runSearch({ scrollToActive: false, resetIndex: false });
  }, 250);

  function getSelectedShortText() {
    try {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return '';
      const text = sel.toString().trim();
      if (!text || text.length > 80 || /[\r\n]/.test(text)) return '';
      return text;
    } catch {
      return '';
    }
  }

  function runSearch({ scrollToActive = false, resetIndex = false } = {}) {
    if (disposed) return;
    const scopeInfo = resolveScope(state.scope, adapterHint);
    currentScrollContainer = scopeInfo.scrollContainer;

    const sessionChanged = Boolean(lastSessionKey && scopeInfo.sessionKey !== lastSessionKey);
    lastSessionKey = scopeInfo.sessionKey;

    if (!state.query) {
      state.matches = [];
      state.truncated = false;
      state.error = null;
      state.activeIndex = -1;
      state.markers = [];
      highlighter.clear();
      liveObserver.stop();
      ui.render(state);
      return;
    }

    const result = searchDOM(scopeInfo.roots, state.query, {
      caseSensitive: state.caseSensitive,
      wholeWord: state.wholeWord,
      regex: state.regex,
      maxMatches,
      excludeSelectors: scopeInfo.excludeSelectors,
    });

    state.matches = result.matches;
    state.truncated = result.truncated;
    state.error = result.error;

    if (state.matches.length === 0) {
      state.activeIndex = -1;
    } else if (resetIndex || sessionChanged || state.activeIndex < 0) {
      state.activeIndex = 0;
    } else if (state.activeIndex >= state.matches.length) {
      state.activeIndex = state.matches.length - 1;
    }

    highlighter.apply(state.matches, state.activeIndex);
    state.markers = computeMinimapMarkers(state.matches, state.activeIndex, currentScrollContainer);
    ui.render(state);

    if (scrollToActive && state.activeIndex >= 0 && state.matches[state.activeIndex]) {
      highlighter.scrollToMatch(state.matches[state.activeIndex], currentScrollContainer);
    }

    // Keep live observer running while open with active query
    if (state.open && state.query) {
      liveObserver.start(document.body);
    }
  }

  function open(initialQuery) {
    if (disposed) return;
    if (!state.open) {
      lastFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      state.open = true;
    }
    const candidate = typeof initialQuery === 'string' ? initialQuery : getSelectedShortText();
    if (candidate) {
      state.query = candidate;
    }
    ui.mount(options.mountContainer);
    runSearch({ scrollToActive: Boolean(candidate), resetIndex: Boolean(candidate) });
    ui.focusInput(true);
  }

  function close() {
    if (disposed || !state.open) return;
    state.open = false;
    state.markers = [];
    ui.setExpanded(false);
    liveObserver.stop();
    highlighter.clear();
    ui.render(state);
    if (lastFocusEl && lastFocusEl.isConnected) {
      try {
        lastFocusEl.focus({ preventScroll: true });
      } catch {
        // Ignore focus restoration error
      }
    }
    lastFocusEl = null;
  }

  function next() {
    if (!state.open || state.matches.length === 0) return;
    state.activeIndex = (state.activeIndex + 1) % state.matches.length;
    highlighter.apply(state.matches, state.activeIndex);
    state.markers = computeMinimapMarkers(state.matches, state.activeIndex, currentScrollContainer);
    ui.render(state);
    highlighter.scrollToMatch(state.matches[state.activeIndex], currentScrollContainer);
  }

  function prev() {
    if (!state.open || state.matches.length === 0) return;
    state.activeIndex = (state.activeIndex - 1 + state.matches.length) % state.matches.length;
    highlighter.apply(state.matches, state.activeIndex);
    state.markers = computeMinimapMarkers(state.matches, state.activeIndex, currentScrollContainer);
    ui.render(state);
    highlighter.scrollToMatch(state.matches[state.activeIndex], currentScrollContainer);
  }

  function jumpTo(index) {
    if (!state.open || index < 0 || index >= state.matches.length) return;
    state.activeIndex = index;
    highlighter.apply(state.matches, state.activeIndex);
    state.markers = computeMinimapMarkers(state.matches, state.activeIndex, currentScrollContainer);
    ui.render(state);
    highlighter.scrollToMatch(state.matches[state.activeIndex], currentScrollContainer);
  }

  function isTargetInTerminal(target) {
    return target instanceof Element && Boolean(target.closest('.xterm'));
  }

  function hasBlockingModal() {
    const modals = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
    return modals.length > 0;
  }

  function handleKeyDown(e) {
    if (disposed) return;
    const isPrimary = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    const isFindKey = isPrimary && (e.code === 'KeyF' || e.key.toLowerCase() === 'f');

    if (isFindKey) {
      if (isTargetInTerminal(e.target)) return;
      if (!state.open && hasBlockingModal()) return;
      e.preventDefault();
      e.stopPropagation();
      open();
      return;
    }

    if (state.open && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  function handleResize() {
    if (!state.open || state.matches.length === 0) return;
    if (resizeTimer !== null) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      if (!disposed && state.open && state.matches.length > 0) {
        state.markers = computeMinimapMarkers(state.matches, state.activeIndex, currentScrollContainer);
        ui.render(state);
      }
    }, 150);
  }

  function attachGlobalListeners() {
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResize);
  }

  function detachGlobalListeners() {
    window.removeEventListener('keydown', handleKeyDown, true);
    window.removeEventListener('resize', handleResize);
  }

  function mount(container) {
    if (container) options.mountContainer = container;
    ui.mount(options.mountContainer);
    attachGlobalListeners();
  }

  function setLocale(lang) {
    ui.setLocale(lang);
    ui.render(state);
  }

  function dispose() {
    disposed = true;
    if (resizeTimer !== null) {
      clearTimeout(resizeTimer);
      resizeTimer = null;
    }
    detachGlobalListeners();
    liveObserver.stop();
    highlighter.dispose();
    ui.dispose();
  }

  return {
    mount,
    open,
    close,
    toggle: () => (state.open ? close() : open()),
    isOpen: () => state.open,
    next,
    prev,
    jumpTo,
    refresh: () => runSearch({ scrollToActive: false, resetIndex: false }),
    setLocale,
    dispose,
  };
}
  return { createChatFindController };
}

  const { createChatFindController } = createChatFindRuntime();
  const controller = createChatFindController({
    adapterHint: 'generic',
    locale: navigator.language || 'en',
  });
  controller.mount(document.body);
  window.__CHAT_FIND_CONTROLLER__ = controller;
})();

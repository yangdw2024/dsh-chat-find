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

export function createOverlayUI(callbacks, initialLocale = 'zh') {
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

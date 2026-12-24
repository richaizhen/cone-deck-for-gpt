function createConeDeckPanel(settings, jump, loadHistory) {
  // Chrome's UI language can differ from both the page and Accept-Language.
  const uiLanguage = typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage?.();
  const locale = (uiLanguage || navigator.language || 'en').replaceAll('_', '-');
  const traditional = /^zh-(Hant|TW|HK|MO)\b/i.test(locale);
  const language = traditional ? 'zh-TW' : /^zh\b/i.test(locale) ? 'zh-CN' : 'en';
  const labels = language === 'zh-CN' ? {
    navigation: '对话导航', search: '搜索我的提问', clear: '清空搜索', empty: '没有匹配的消息',
    collapse: '收起导航', expand: '展开导航', theme: '主题', light: '浅色', system: '跟随网页', dark: '深色',
    loadShort: '加载全部', stopShort: '停止',
    image: '上传的图片', video: '上传的视频', file: '附件',
    load: '加载全部提问', stop: '停止并返回原处', loading: '正在加载历史', returning: '正在返回原处',
    indexed: '已收录', stopped: '已停止', partial: '可能还有更早的消息，请重试',
    background: '页面已转到后台，加载已停止',
    failed: '未能定位，请先滚动加载这条消息'
  } : language === 'zh-TW' ? {
    navigation: '對話導覽', search: '搜尋我的提問', clear: '清除搜尋', empty: '沒有符合的訊息',
    collapse: '收合導覽', expand: '展開導覽', theme: '主題', light: '淺色', system: '跟隨網頁', dark: '深色',
    loadShort: '載入全部', stopShort: '停止',
    image: '上傳的圖片', video: '上傳的影片', file: '附件',
    load: '載入全部提問', stop: '停止並回到原處', loading: '正在載入記錄', returning: '正在回到原處',
    indexed: '已收錄', stopped: '已停止', partial: '可能還有更早的訊息，請重試',
    background: '頁面已切到背景，載入已停止',
    failed: '找不到這則訊息，請先捲動對話以載入訊息'
  } : {
    navigation: 'Conversation', search: 'Search prompts', clear: 'Clear search', empty: 'No matches',
    collapse: 'Collapse navigator', expand: 'Expand navigator', theme: 'Theme', light: 'Light', system: 'Match page', dark: 'Dark',
    loadShort: 'Load all', stopShort: 'Stop',
    image: 'Image upload', video: 'Video upload', file: 'Attachment',
    load: 'Load all prompts', stop: 'Stop and return', loading: 'Loading history', returning: 'Returning to your place',
    indexed: 'Indexed', stopped: 'Stopped', partial: 'Some messages may be missing. Try again.',
    background: 'Loading stopped when the tab became hidden.',
    failed: 'Message unavailable. Scroll the chat to load it.'
  };
  // Keep the divider on the right in both states. Only the chevron changes direction.
  const sidebar = 'M5 3.5h14q3 0 3 3v11q0 3-3 3H5q-3 0-3-3v-11q0-3 3-3ZM15.5 3.5v17';
  const paths = {
    search: 'M17 17l4 4 M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0',
    clear: 'M6 6l12 12M6 18L18 6',
    load: 'M4 5h16M4 12l4-4 4 4M8 8v12M15 12h5M15 17h5',
    stop: 'M6 6h12v12H6Z',
    collapse: sidebar + 'M7.5 9l3 3-3 3',
    expand: sidebar + 'M10 9l-3 3 3 3',
    // SunMoon, ChevronUp and Check from Lucide. See THIRD_PARTY_NOTICES.txt.
    theme: 'M12 2v2 M14.837 16.385a6 6 0 1 1-7.223-7.222c.624-.147.97.66.715 1.248a4 4 0 0 0 5.26 5.259c.589-.255 1.396.09 1.248.715 M16 12a4 4 0 0 0-4-4 M19 5l-1.256 1.256 M20 12h2',
    up: 'm18 15-6-6-6 6',
    check: 'M20 6 9 17l-5-5',
    light: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    system: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 18v3m-4 0h8',
    dark: 'M21 13A9 9 0 0 1 11 3a9.1 9.1 0 1 0 10 10Z',
    image: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l6-6 5 5 3-3 4 4M16 8a1 1 0 1 0 0 .01',
    video: 'M4 5h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM16 10l6-4v12l-6-4',
    file: 'M20 11L11 20a5.7 5.7 0 0 1-8-8L13 2a4 4 0 0 1 5.6 5.6L9 17.2a2.3 2.3 0 0 1-3.2-3.2L15 5'
  };
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = 'cn-' + className;
    if (text) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    return node;
  }
  function control(name, onClick) {
    const button = element('button', 'control');
    button.title = labels[name];
    button.setAttribute('aria-label', labels[name]);
    button.append(icon(name));
    button.addEventListener('click', onClick);
    return button;
  }

  const panel = element('nav');
  panel.id = 'cn-panel';
  const version = typeof chrome !== 'undefined' && chrome.runtime?.getManifest?.().version;
  if (version) panel.dataset.version = version;
  panel.lang = language;
  panel.setAttribute('aria-label', labels.navigation);
  panel.hidden = true;
  const expanded = element('div', 'expanded');
  const searchRow = element('div', 'search-row');
  const collapse = control('collapse', () => toggle(true));
  collapse.classList.add('cn-collapse');
  collapse.setAttribute('aria-expanded', 'true');
  const search = element('div', 'search');
  const input = element('input');
  input.type = 'text';
  input.placeholder = labels.search;
  input.setAttribute('aria-label', labels.search);
  input.autocomplete = 'off';
  input.spellcheck = false;
  const clear = control('clear', () => {
    input.value = '';
    filter();
    input.focus();
  });
  clear.hidden = true;
  search.append(icon('search'), input, clear);
  searchRow.append(search, collapse);
  const list = element('div', 'list');
  const footer = element('div', 'footer');
  const load = control('load', () => loadHistory());
  load.classList.add('cn-load');
  load.append(element('span', 'action-label', labels.loadShort));
  const picker = element('div', 'picker');
  const trigger = control('theme', () => {
    if (themes.hidden) openThemes();
    else closeThemes(true);
  });
  trigger.classList.add('cn-theme-trigger');
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  const themes = element('div', 'themes');
  themes.id = 'cn-theme-menu';
  themes.hidden = true;
  themes.setAttribute('role', 'menu');
  themes.setAttribute('aria-label', labels.theme);
  trigger.setAttribute('aria-controls', themes.id);
  for (const theme of ['light', 'system', 'dark']) {
    const button = control(theme, () => {
      applyTheme(theme);
      closeThemes(true);
      save({ cnTheme: theme });
    });
    // ChatGPT assigns a color scheme to every [data-theme] element. Only
    // the panel sets that attribute so all choices inherit the same colors.
    button.value = theme;
    button.tabIndex = -1;
    button.setAttribute('role', 'menuitemradio');
    button.removeAttribute('title');
    button.append(element('span', 'theme-label', labels[theme]), icon('check'));
    themes.append(button);
  }
  picker.append(trigger, themes);
  footer.append(load, picker);
  expanded.append(searchRow, list, footer);
  const rail = element('div', 'rail');
  const expand = control('expand', () => toggle(false));
  expand.classList.add('cn-expand');
  expand.setAttribute('aria-expanded', 'false');
  const dots = element('div', 'dots');
  rail.append(expand, dots);
  const status = element('div', 'status');
  status.setAttribute('role', 'status');
  panel.append(expanded, rail, status);

  let preferredCollapsed = settings.cdNavCollapsed === true;
  let compact = false;
  let opened = false;
  let active = null;
  let entries = [];
  let query = '';
  let noticeTimer;
  const rows = new Map();
  const pins = new Map();

  async function save(value) {
    try { await chrome.storage.local.set(value); } catch { /* Preferences are optional. */ }
  }
  function applyTheme(theme) {
    panel.dataset.theme = theme;
    trigger.title = labels.theme + ' · ' + labels[theme];
    trigger.setAttribute('aria-label', trigger.title);
    trigger.replaceChildren(icon(theme === 'system' ? 'theme' : theme), icon('up'));
    for (const button of themes.children) {
      button.setAttribute('aria-checked', String(button.value === theme));
    }
  }
  applyTheme(['dark', 'light'].includes(settings.cnTheme) ? settings.cnTheme : 'system');

  function closeOutside(event) {
    if (!picker.contains(event.target)) closeThemes();
  }
  function closeThemes(restoreFocus = false) {
    if (themes.hidden) return;
    themes.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', closeOutside, true);
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }
  function openThemes(last = false) {
    themes.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', closeOutside, true);
    (last ? themes.lastElementChild : themes.firstElementChild).focus({ preventScroll: true });
  }
  picker.addEventListener('focusout', event => {
    if (!picker.contains(event.relatedTarget)) closeThemes();
  });
  picker.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    event.stopPropagation();
    if (key === 'Escape' && !themes.hidden) {
      event.preventDefault();
      closeThemes(true);
    } else if (key === 'Tab' && !themes.hidden) {
      // Let the browser move from the trigger to the next/previous control.
      closeThemes(true);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      const up = key === 'ArrowUp';
      if (themes.hidden) return openThemes(up);
      const next = up ? event.target.previousElementSibling : event.target.nextElementSibling;
      (next || (up ? themes.lastElementChild : themes.firstElementChild)).focus({ preventScroll: true });
    } else if (!themes.hidden && (key === 'Home' || key === 'End')) {
      event.preventDefault();
      (key === 'Home' ? themes.firstElementChild : themes.lastElementChild).focus({ preventScroll: true });
    }
  });

  function syncMode() {
    const collapsed = preferredCollapsed || (compact && !opened);
    if (collapsed) closeThemes();
    expanded.hidden = collapsed;
    rail.hidden = !collapsed;
    reveal();
  }
  function toggle(collapsed) {
    opened = !collapsed && compact;
    preferredCollapsed = collapsed;
    syncMode();
    (collapsed ? expand : input).focus({ preventScroll: true });
    save({ cdNavCollapsed: collapsed });
  }
  function layout(root, scroller) {
    const right = Math.min(innerWidth, scroller.getBoundingClientRect().right);
    const gutter = right - root.getBoundingClientRect().right;
    const narrow = gutter < 204 || innerWidth < 760;
    const inset = narrow ? 6 : 12;
    panel.style.right = Math.max(0, innerWidth - right) + inset + 'px';
    panel.style.setProperty('--cn-width', (narrow ? 240 : Math.min(252, gutter - inset - 8)) + 'px');
    if (compact !== narrow) {
      compact = narrow;
      opened = false;
      syncMode();
    }
  }
  function reveal() {
    if (panel.hidden) return;
    const box = expanded.hidden ? dots : list;
    const row = (expanded.hidden ? pins : rows).get(active);
    if (!row || !box.clientHeight) return;
    // Only scroll our own list. scrollIntoView could move the host page.
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
    }
  }

  function select(id) {
    if (id === active) return;
    for (const map of [rows, pins]) {
      map.get(active)?.removeAttribute('aria-current');
      map.get(id)?.setAttribute('aria-current', 'true');
    }
    active = id;
    if (!query || expanded.hidden) reveal();
  }

  function snippet(text, match) {
    const span = element('span', 'text');
    span.dir = 'auto';
    if (!match) {
      span.textContent = text.slice(0, 160);
      return span;
    }
    const start = Math.max(0, match.index - 10);
    const end = match.index + match[0].length;
    span.append((start ? '…' : '') + text.slice(start, match.index),
      element('mark', 'match', match[0]), text.slice(end, end + 80));
    return span;
  }

  function drawList() {
    rows.clear();
    const fragment = document.createDocumentFragment();
    const pattern = query && new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
    entries.forEach(({ id, label, kind }, i) => {
      const match = pattern && pattern.exec(label);
      if (pattern && !match) return;
      const row = element('button', 'item');
      row.dataset.id = id;
      row.title = label.slice(0, 500);
      if (active === id) row.setAttribute('aria-current', 'true');
      row.append(element('span', 'index', String(i + 1)));
      if (kind !== 'text') row.append(icon(kind));
      row.append(snippet(label, match));
      rows.set(id, row);
      fragment.append(row);
    });
    list.replaceChildren(rows.size ? fragment : element('div', 'empty', labels.empty));
  }

  function render(items) {
    if (!items.length) closeThemes();
    entries = items.map(({ id, text, kind, count }) => ({
      id, kind, label: text || labels[kind] + (count > 1 ? ' ×' + count : '')
    }));
    panel.hidden = !entries.length;
    drawList();
    pins.clear();
    const fragment = document.createDocumentFragment();
    entries.forEach(({ id, label }, i) => {
      const dot = element('button', 'dot');
      dot.dataset.id = id;
      dot.title = (i + 1) + ' · ' + label.slice(0, 100);
      dot.setAttribute('aria-label', dot.title);
      if (id === active) dot.setAttribute('aria-current', 'true');
      pins.set(id, dot);
      fragment.append(dot);
    });
    dots.replaceChildren(fragment);
    if (!query || expanded.hidden) reveal();
  }

  function filter() {
    query = ConeDeckThread.clean(input.value);
    clear.hidden = !input.value;
    drawList();
    list.scrollTop = 0;
    if (!query) reveal();
  }
  input.addEventListener('input', event => { if (!event.isComposing) filter(); });
  input.addEventListener('compositionend', filter);
  input.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      if (input.value) clear.click();
      else toggle(true);
    }
    if (event.key === 'Enter') list.querySelector('button')?.click();
  });
  panel.addEventListener('click', event => {
    const button = event.target.closest('button[data-id]');
    if (!button) return;
    if (compact && opened) {
      opened = false;
      syncMode();
      expand.focus({ preventScroll: true });
    }
    status.textContent = '';
    jump(button.dataset.id);
  });
  function notice(text) {
    clearTimeout(noticeTimer);
    status.textContent = text;
    noticeTimer = setTimeout(() => { status.textContent = ''; }, 3200);
  }
  function historyStatus(state, count) {
    clearTimeout(noticeTimer);
    const busy = state === 'loading' || state === 'returning';
    if (busy !== panel.hasAttribute('data-indexing')) {
      panel.toggleAttribute('data-indexing', busy);
      const name = busy ? 'stop' : 'load';
      load.title = labels[name];
      load.setAttribute('aria-label', labels[name]);
      load.replaceChildren(icon(name), element('span', 'action-label', labels[name + 'Short']));
    }
    const total = language === 'en' ? count + (count === 1 ? ' item' : ' items') :
      count + (language === 'zh-CN' ? ' 项' : ' 項');
    const message = labels[state] + (state === 'loading' || state === 'indexed' ? ' · ' + total : '');
    if (!busy) notice(message);
    else if (status.textContent !== message) status.textContent = message;
  }
  function failed() { notice(labels.failed); }
  function reset() {
    input.value = query = status.textContent = '';
    clear.hidden = true;
    active = null;
    opened = false;
    render([]);
    syncMode();
  }
  syncMode();
  return { panel, layout, render, select, reset, failed, historyStatus };
}

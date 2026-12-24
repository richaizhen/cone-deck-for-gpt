// ChatGPT DOM adapter. Only the extension's isolated world sees these bindings.
const ConeDeckThread = (() => {
  const timeline = '[data-app-action-timeline-scroll]';
  const conversation = '[data-thread-find-target="conversation"], [data-chatgpt-conversation-selection-target]';
  const unit = '[data-chatgpt-search-unit-key$=":user"], [data-content-search-unit-key$=":user"]';
  const bubble = '[data-user-message-bubble="true"]';
  const user = `${unit}, ${bubble}, [data-message-author-role="user"], [data-turn="user"]`;
  const assistant = '[data-chatgpt-search-unit-key$=":assistant"], [data-content-search-unit-key$=":assistant"], [data-message-author-role="assistant"], [data-turn="assistant"]';
  const ignored = `#cn-panel, aside, nav, dialog, [role="dialog"], [hidden], [inert], [aria-hidden="true"],
    [data-transcript-hidden="true"], ${timeline}[role="presentation"]`;
  const wrapper = '[data-turn-key], [data-testid^="conversation-turn-"], [data-turn-id]';
  const tile = '[data-composer-attachment-pill], [data-annotation-attachment], [class~="group/file-tile"], [data-testid^="file-attachment"]';
  // A virtualized turn can disappear before the thumbnail replaces this
  // placeholder. Use its filename only for classification, never for display.
  const pendingUpload = '[role="status"][aria-busy="true"][aria-label]';
  const media = `${tile}, ${pendingUpload}, [class~="group/message-image"], video, img`;
  const skipText = `${media}, button, [role="button"], svg, .sr-only, [hidden], [aria-hidden="true"],
    [data-conversation-role], [contenteditable], textarea, script, style`;
  const clean = text => (text || '').replace(/\s+/g, ' ').trim();

  function isVisible(el) {
    return !el.closest(ignored) && (el.getClientRects().length || getComputedStyle(el).display === 'contents');
  }

  function visible(root, selector) {
    const first = root.querySelector(selector);
    if (!first || isVisible(first)) return first;
    return Array.from(root.querySelectorAll(selector)).find(isVisible);
  }

  function findRoot() {
    // A second, non-interactive transcript may coexist with the active one.
    const region = visible(document, `${timeline}[role="region"]`) || visible(document, timeline);
    const main = region || visible(document, 'main, [role="main"], #thread');
    if (!main && !/\/(c|share)\/[^/]+/.test(location.pathname)) return null;
    const scope = main || document.body;
    const root = visible(scope, conversation);
    const routeId = location.pathname.match(/\/c\/([^/]+)\/?$/)?.[1];
    const owner = root?.getAttribute('data-chatgpt-conversation-selection-target');
    if (routeId && owner && owner !== 'true' && owner !== routeId) return null;
    return root || scope;
  }

  function historyPending(root) {
    return root.getAttribute('aria-busy') === 'true' || hasEarlierIndicator(root);
  }

  function hasEarlierIndicator(root) {
    // The leading progress indicator is a sibling of the virtual list. It
    // disappears when there are no older batches. Don't match a busy upload,
    // a streaming reply, another conversation, or localized message text.
    const lead = root.firstElementChild;
    if (!lead || !root.matches(conversation)) return false;
    const progress = '[role="status"], [role="progressbar"], [aria-busy="true"]';
    const indicator = lead.matches(progress) ? lead : lead.querySelector(progress);
    if (!indicator || indicator.closest(`${wrapper}, ${user}, ${assistant}, [data-virtualized-turn]`)) return false;
    return isVisible(indicator) && (indicator.matches('[role="progressbar"], [aria-busy="true"]') ||
      !!indicator.querySelector('[class*="animate-spin"], [role="progressbar"]'));
  }

  function scrollerFor(node) {
    const region = node.closest(timeline);
    if (region) return region;
    // Older layouts have multiple overflow:auto wrappers, some with no overflow.
    let best = document.scrollingElement;
    let overflow = 0;
    for (let el = node.parentElement; el && el !== document.body; el = el.parentElement) {
      if (!/^(auto|scroll)$/.test(getComputedStyle(el).overflowY) || !el.clientHeight) continue;
      const distance = el.scrollHeight - el.clientHeight;
      if (distance > overflow || best === document.scrollingElement) {
        overflow = distance;
        best = el;
      }
    }
    return best;
  }

  function uploadKind(el) {
    if (el.closest('[class*="avatar"], [data-testid="avatar"], [role="presentation"]')) return null;
    const name = el.querySelector('.truncate.font-semibold, .block.truncate, [data-file-name], .truncate');
    const pending = el.matches(pendingUpload);
    const label = clean((pending && el.getAttribute('aria-label')) || el.getAttribute('data-file-name') || el.getAttribute('title') ||
      name?.getAttribute('data-file-name') || name?.textContent || el.getAttribute('alt') || el.textContent);
    if (el.matches('video') || el.querySelector('video') || /\.(mp4|mov|webm|m4v|avi|mkv|ogv)\b/i.test(label)) return 'video';
    if (/\.(png|jpe?g|webp|gif|svg|bmp|heic|heif|avif)\b/i.test(label)) return 'image';
    if (el.matches(tile)) return 'file';
    if (pending) return null; // Ignore generic loading indicators in a message.
    if (el.matches('img') && !el.closest('button') &&
        !/^(image|uploaded image|图片|已上传的图片)$/i.test(label)) return null;
    return 'image';
  }

  function promptText(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.data;
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(skipText)) return '';
    if (node.tagName === 'BR') return ' ';
    const text = Array.from(node.childNodes, promptText).join('');
    return /^(DIV|P|LI|PRE)$/.test(node.tagName) ? text + ' ' : text;
  }

  function partsFor(message) {
    // Files may be siblings of the inner search unit, even without a text bubble.
    const parts = [];
    const body = message.matches(bubble) ? message : message.querySelector(bubble) || message;
    const targets = body.querySelectorAll('[data-search-result-target]');
    const prompt = targets[0] || body.querySelector('.whitespace-pre-wrap') || body;
    const text = clean(targets.length ? Array.from(targets, promptText).join(' ') : promptText(body));
    if (text) parts.push({ node: prompt, kind: 'text', text });
    for (const node of message.querySelectorAll(media)) {
      const parent = node.parentElement.closest(media);
      if ((parent && message.contains(parent)) || node.closest('[hidden], .sr-only')) continue;
      const kind = uploadKind(node);
      if (kind) parts.push({ node, kind, count: 1 });
    }
    parts.sort((a, b) => a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    const grouped = [];
    for (const part of parts) {
      const last = grouped.at(-1);
      if (part.kind !== 'text' && last?.kind === part.kind) last.count++;
      else grouped.push(part);
    }
    return grouped;
  }

  function read(root) {
    const seen = new Set();
    const turns = [];
    if (!root) return turns;
    for (const node of root.querySelectorAll(user)) {
      // Only take the outermost user unit. A turn can also contain an assistant reply.
      if (node.parentElement.closest(user) || node.closest(assistant) || !isVisible(node)) continue;
      const turn = node.closest(wrapper);
      const number = turn?.dataset.testid?.match(/^conversation-turn-(\d+)$/)?.[1];
      const message = node.matches('[data-turn="user"]') ? node.querySelector('[data-message-author-role="user"]') || node : node;
      const id = node.dataset.chatgptSearchMessageIds?.split(/[\s,]/)[0] || message.dataset.messageId ||
        turn?.dataset.turnKey || turn?.dataset.turnId || node.dataset.acceptedPromptId;
      const key = id || (number ? 'turn-' + number : node.dataset.chatgptSearchUnitKey || node.dataset.contentSearchUnitKey);
      if (key && seen.has(key)) continue;
      const parts = partsFor(message);
      if (!parts.length) continue;
      seen.add(key);
      turns.push({
        key: key || 'row-' + turns.length, slot: turn?.dataset.turnKey,
        number: number ? Number(number) : null, node, parts
      });
    }
    return turns;
  }

  function observe(panel, refresh) {
    const structural = `${timeline}, ${conversation}, ${wrapper}, ${user}, main, [role="main"]`;
    const relevant = change => {
      const target = change.target.nodeType === Node.ELEMENT_NODE ? change.target : change.target.parentElement;
      if (!target || panel.contains(target) || target.closest(assistant)) return false;
      if (target.closest(user)) return true;
      if (change.type === 'characterData') return false;
      if (change.type === 'attributes') {
        if (['aria-label', 'aria-busy'].includes(change.attributeName)) return false;
        if (['role', 'aria-hidden', 'inert', 'hidden'].includes(change.attributeName)) {
          return target.matches(structural) || !!target.querySelector(structural);
        }
        return true;
      }
      return [...change.addedNodes, ...change.removedNodes].some(node =>
        node === panel || (node.nodeType === Node.ELEMENT_NODE && (node.matches(structural) || node.querySelector(structural))));
    };
    const observer = new MutationObserver(changes => {
      if (changes.some(relevant)) refresh();
    });
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ['role', 'hidden', 'aria-hidden', 'inert', 'data-transcript-hidden',
        'data-thread-find-target', 'data-chatgpt-conversation-selection-target', 'data-app-action-timeline-scroll',
        'data-turn', 'data-turn-key', 'data-message-id', 'data-message-author-role', 'data-user-message-bubble',
        'data-chatgpt-search-unit-key', 'data-chatgpt-search-message-ids', 'data-content-search-unit-key',
        'data-composer-attachment-pill', 'alt', 'data-file-name', 'aria-label', 'aria-busy']
    });
    return observer;
  }

  return { findRoot, historyPending, hasEarlierIndicator, scrollerFor, read, observe, clean };
})();

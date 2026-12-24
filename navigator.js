(async () => {
  let settings = {};
  try { settings = await chrome.storage.local.get(['cnTheme', 'cdNavCollapsed']); } catch { /* Use defaults. */ }
  const thread = ConeDeckThread;
  const view = createConeDeckPanel(settings, jump, loadHistory);
  // ChatGPT can add a project prefix to an already open conversation.
  const path = () => location.pathname.match(/\/(?:c|share)\/[^/]+(?=\/?$)/)?.[0] || location.pathname.replace(/\/$/, '');
  let route = path();
  let root = null;
  let scroller = null;
  let cachedTurns = []; // Plain data only. Never retain detached conversation subtrees.
  let entries = [];
  let measuredHeight = 0;
  let retryTimer;
  let uploadTimer;
  let uploadWaits = new WeakMap();
  let retries = 0;
  const mounted = new Map();
  const rendered = [];
  let visibleTurns = new WeakMap();
  let previousTurns = new WeakMap();
  let frame = 0;
  let dirty = true;
  let measure = true;
  let moving = null;
  let indexing = null;
  let verifiedHead = null;
  let flash = null;

  // Loading history adds height ABOVE existing messages. Rebase saved offsets
  // before ordering an unseen window or using one of those offsets for a jump.
  function alignWindow(current) {
    const height = scroller.scrollHeight;
    const growth = height - measuredHeight;
    const previousHeight = measuredHeight;
    measuredHeight = height;
    // On the return pass, newly measured turns generally expand *below* the
    // part already walked. Their offsets are measured again in reading order.
    if (!cachedTurns.length || !growth || indexing?.forward) return;

    const known = new Map(cachedTurns.map(turn => [turn.key, turn.top]));
    const shared = current.find(turn => known.has(turn.key));
    let shift = 0;
    if (indexing?.fromEnd) {
      // The verified suffix stays anchored at the bottom. Its first turn
      // can itself shrink when the previous batch arrives, so a shared
      // turn's top can overstate the displacement of everything below it.
      shift = growth;
    } else if (shared) {
      // A shared message distinguishes prepending from a growing reply below.
      shift = shared.top - known.get(shared.key);
    } else if (growth > 0 && current[0].top < previousHeight - scroller.clientHeight &&
               current[0].top < cachedTurns[0].top + growth) {
      // No overlap. Earlier windows can start at a larger absolute top than
      // before, but their distance from the bottom increases monotonically.
      shift = growth;
    }
    if (Math.abs(shift) < 1) return;
    for (const turn of cachedTurns) {
      turn.top += shift;
      for (const part of turn.items) part.top += shift;
    }
  }

  function merge(current) {
    clearTimeout(uploadTimer);
    const previousWaits = uploadWaits;
    uploadWaits = new WeakMap();
    alignWindow(current);
    if (!cachedTurns.length || current.every(turn => turn.key.startsWith('row-'))) return current;
    if (current.every(turn => turn.number !== null) && cachedTurns.every(turn => turn.number !== null)) {
      const numbered = new Map(cachedTurns.map(turn => [turn.number, turn]));
      for (const turn of current) {
        const prior = numbered.get(turn.number);
        if (prior && prior.key !== turn.key) {
          // Editing a prompt can replace the rest of the branch.
          for (const n of numbered.keys()) if (n >= turn.number) numbered.delete(n);
        }
        numbered.set(turn.number, turn);
      }
      return [...numbered.values()].sort((a, b) => a.number - b.number);
    }
    // A prompt edit can keep the turn wrapper while replacing the message ID.
    // Window-relative fallback keys are never evidence of an edit.
    const slots = new Set(current.map(turn => turn.slot).filter(slot => slot && !slot.startsWith('fallback-turn-')));
    const ids = new Set(current.map(turn => turn.key));
    const edit = cachedTurns.findIndex(turn => slots.has(turn.slot) && !ids.has(turn.key));
    if (edit >= 0) cachedTurns = cachedTurns.slice(0, edit);
    const merged = new Map(cachedTurns.map(turn => [turn.key, turn]));
    let retryAt = Infinity;
    const now = performance.now();
    for (const turn of current) {
      const prior = merged.get(turn.key);
      // The same caption can remount a few frames before its upload. Keep
      // known rows and offsets stable until the complete turn is available.
      // A real removal must still be reflected after the short grace period.
      if (prior && turn.items.length < prior.items.length &&
          turn.items.every(item => prior.items.some(old => old.id === item.id && old.text === item.text))) {
        const caption = mounted.get(turn.items.find(item => item.kind === 'text')?.id);
        // The old visit may have ended before the upload appeared. Only
        // preserve the deadline across scans of this same mounted caption.
        const until = previousWaits.get(caption) ?? now + 220;
        if (caption && now < until) {
          uploadWaits.set(caption, until);
          for (const item of turn.items) mounted.delete(item.id);
          turn.items = prior.items.map(item => ({...item, top: item.top + turn.top - prior.top}));
          retryAt = Math.min(retryAt, until);
        }
      }
      merged.set(turn.key, turn);
    }
    if (Number.isFinite(retryAt)) uploadTimer = setTimeout(() => schedule(), retryAt - now);
    return [...merged.values()].sort((a, b) => a.top - b.top);
  }

  function viewportTop() {
    return scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  }
  function anchor() {
    return viewportTop() + Math.min(108, scroller.clientHeight * 0.22);
  }

  const resize = new ResizeObserver(() => {
    measure = true;
    // Content may have been mounted while its containing pane was display:none.
    schedule(!mounted.size || (scroller && Math.abs(scroller.scrollHeight - measuredHeight) > scroller.clientHeight));
  });
  function bind(nextRoot, nextScroller) {
    if (root === nextRoot && scroller === nextScroller) return;
    if (indexing) {
      indexing.viewport?.release();
      indexing.viewport = nextRoot && nextScroller && holdConeDeckViewport(nextRoot, nextScroller, false);
    }
    const scrollTarget = el => el === document.scrollingElement ? window : el;
    if (scroller) scrollTarget(scroller).removeEventListener('scroll', onScroll);
    resize.disconnect();
    root = nextRoot;
    scroller = nextScroller;
    if (root) resize.observe(root);
    if (scroller) {
      resize.observe(scroller);
      scrollTarget(scroller).addEventListener('scroll', onScroll, { passive: true });
    }
  }

  function resetRoute() {
    const next = path();
    if (route === next) return;
    finishIndexing('stopped');
    cancelJump();
    flash?.cancel();
    // Navigation can commit the URL before React replaces the old transcript.
    // A new chat receiving its first /c/ URL, however, keeps the same nodes.
    previousTurns = /\/(c|share)\/[^/]+$/.test(route) ? visibleTurns : new WeakMap();
    visibleTurns = new WeakMap();
    uploadWaits = new WeakMap();
    rendered.length = 0;
    route = next;
    verifiedHead = null;
    cachedTurns = [];
    measuredHeight = 0;
    clearTimeout(uploadTimer);
    clearTimeout(retryTimer);
    retryTimer = null;
    retries = 0;
    entries = [];
    mounted.clear();
    bind(null, null);
    delete view.panel.dataset.loadMs;
    view.reset();
  }

  function scan() {
    resetRoute();
    // A synchronous history probe can consume a mutation before the scheduled
    // animation frame. Read that window once, whichever runs first.
    dirty = false;
    measure = true;
    if (!view.panel.isConnected) document.body.append(view.panel);
    let scope = thread.findRoot();
    // The transcript can be unmounted between history batches. Don't switch
    // a scan to a generic page container or a different pane in the meantime.
    if (indexing?.owner && scope?.getAttribute('data-chatgpt-conversation-selection-target') !== indexing.owner) {
      scope = null;
    }
    const turns = thread.read(scope).filter(({ node, key }) => previousTurns.get(node)?.key !== key);
    const first = turns[0]?.node;
    const next = first ? thread.scrollerFor(first) : scope === root ? scroller : null;
    bind(scope, next);
    mounted.clear();
    rendered.length = 0;
    if (!first) {
      // During virtualization there may briefly be no mounted user messages.
      uploadWaits = new WeakMap();
      clearTimeout(uploadTimer);
      view.panel.hidden = !entries.length || (!indexing && (!scope || !scroller));
      // Hydration may reveal an existing subtree without a matching DOM mutation.
      // Retry only during initial load, never poll a populated or idle page.
      if (!entries.length && route && !retryTimer && retries < 6) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          schedule();
        }, 150 * 2 ** retries++);
      }
      return;
    }
    clearTimeout(retryTimer);
    retryTimer = null;

    const origin = scroller.scrollTop - viewportTop();
    const current = turns.map(({ key, slot, number, node, parts }) => {
      const top = node.getBoundingClientRect().top + origin;
      // A late thumbnail inserted before the text must never inherit the
      // prompt's jump target or change the reading bookmark.
      const occurrences = new Map();
      const items = parts.map(({ node, ...part }) => {
        const index = occurrences.get(part.kind) || 0;
        occurrences.set(part.kind, index + 1);
        const id = key + '/' + part.kind + '-' + index;
        mounted.set(id, node);
        return { ...part, id, top: node.getBoundingClientRect().top + origin };
      });
      // Include time spent on screen before the click. A replacement user
      // node or a different message in the same wrapper starts a fresh wait.
      const prior = visibleTurns.get(node);
      const textOnly = items.length === 1 && items[0].kind === 'text';
      const same = prior?.key === key && (!textOnly || prior.textOnly);
      const observation = { key, since: same ? prior.since : performance.now(), firstId: items[0].id, textOnly };
      visibleTurns.set(node, observation);
      rendered.push(observation);
      return { key, slot, number, top, items };
    });
    cachedTurns = merge(current);
    const updated = cachedTurns.flatMap(turn => turn.items);
    const changed = entries.length !== updated.length || updated.some((item, i) => {
      const old = entries[i];
      return old.id !== item.id || old.text !== item.text || old.kind !== item.kind || old.count !== item.count;
    });
    entries = updated;
    if (view.panel.hidden) view.panel.hidden = false;
    if (changed && indexing) {
      // Keep rows stable until completion so the stop button and current
      // selection don't move under the pointer as earlier entries arrive.
      indexing.changed = true;
      if (!indexing.returning) view.historyStatus('loading', entries.length);
    } else if (changed) view.render(entries);
  }

  function trackPosition() {
    if (moving || indexing || !mounted.size) return;
    const line = anchor() + 2;
    let active = null;
    // Keep the preceding prompt active while reading a long assistant reply.
    for (const [id, node] of mounted) {
      if (!node.isConnected) continue;
      if (active && node.getBoundingClientRect().top > line) break;
      active = id;
    }
    view.select(active);
  }

  function schedule(rescan = true) {
    dirty ||= rescan;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (dirty || path() !== route) scan();
      if (measure && scroller && root && !view.panel.hidden) view.layout(root, scroller);
      measure = false;
      trackPosition();
    });
  }
  function onScroll() {
    // The active row stays put during a history scan. DOM and resize observers
    // still collect every newly mounted window.
    if (!indexing || !mounted.size) schedule(!mounted.size);
  }

  function cancelJump() {
    moving?.abort();
    moving = null;
    view.panel.removeAttribute('aria-busy');
  }

  function finishIndexing(state) {
    const task = indexing;
    if (!task) return;
    indexing = null;
    verifiedHead = state === 'indexed' ? task.verifiedHead : null;
    task.controller.abort();
    task.viewport?.release();
    view.historyStatus(state, entries.length);
    if (task.changed) view.render(entries);
    if (state === 'indexed') view.panel.dataset.loadMs = Math.round(performance.now() - task.started);
    schedule();
  }

  async function loadHistory() {
    if (indexing) {
      indexing.stop = true;
      return;
    }
    const started = performance.now();
    delete view.panel.dataset.loadMs;
    cancelJump();
    flash?.cancel();
    scan();
    if (!root || !scroller || !entries.length || !scroller.clientHeight) return;
    const task = {
      controller: new AbortController(), stop: false, forward: false,
      started, rendered, previousHead: verifiedHead,
      owner: root.getAttribute('data-chatgpt-conversation-selection-target')
    };
    const { signal } = task.controller;
    const startRoute = route;
    indexing = task;
    view.historyStatus('loading', entries.length);
    const interrupt = () => finishIndexing('stopped');
    const onVisibility = () => { if (document.hidden) finishIndexing('background'); };
    function snapshot() {
      signal.throwIfAborted();
      if (path() !== startRoute) interrupt();
      onVisibility();
      signal.throwIfAborted();
      // While ChatGPT is fetching history the viewport can stay unchanged
      // for seconds. Poll the leading indicator without re-reading every turn.
      if (dirty || !mounted.size || !root?.isConnected || !scroller?.isConnected ||
          scroller.scrollHeight !== measuredHeight) scan();
      signal.throwIfAborted();
      if (!root?.isConnected || !scroller?.isConnected || !scroller.clientHeight) return null;
      return { entries, mounted, root, scroller };
    }

    // Stop/Escape asks to restore the bookmark. Direct manipulation of the
    // conversation takes priority instead, with no subsequent scroll writes.
    for (const name of ['pointerdown', 'wheel', 'touchstart']) {
      window.addEventListener(name, event => {
        if (!event.isTrusted || view.panel.contains(event.target)) return;
        // Horizontal trackpad movement and zero-delta wheel phases do not
        // indicate that the reader has taken over vertical scrolling.
        if (event.type === 'wheel' && !event.deltaY) return;
        interrupt();
      }, { signal, capture: true, passive: true });
    }
    window.addEventListener('keydown', event => {
      if (!event.isTrusted || ['Shift','Control','Alt','Meta'].includes(event.key)) return;
      if (event.key === 'Escape' && !event.isComposing) {
        // Dismiss the open theme menu before cancelling the history scan.
        if (view.panel.querySelector('[role="menu"]:focus-within')) return;
        event.preventDefault();
        event.stopPropagation();
        task.stop = true;
      } else if (!view.panel.contains(event.target)) interrupt();
    }, { signal, capture: true });
    window.addEventListener('pagehide', interrupt, { signal });
    document.addEventListener('visibilitychange', onVisibility, { signal });

    try {
      if (scroller.scrollHeight > scroller.clientHeight + 1 || thread.historyPending(root)) {
        task.viewport = holdConeDeckViewport(root, scroller);
        await task.viewport.ready;
        signal.throwIfAborted();
      }
      const outcome = await indexConeDeckHistory(task, snapshot, () => {
        task.returning = true;
        view.historyStatus('returning');
      });
      if (!signal.aborted) finishIndexing(outcome);
    } catch (error) {
      if (signal.aborted) return;
      finishIndexing('partial');
      console.warn('Cone Deck could not finish indexing', error.name);
    }
  }

  function jump(id) {
    finishIndexing('stopped');
    cancelJump();
    flash?.cancel();
    scan();
    const target = entries.find(item => item.id === id);
    if (!scroller || !target) return;
    view.select(id);
    const controller = new AbortController();
    moving = controller;
    for (const name of ['wheel', 'pointerdown', 'touchstart', 'keydown']) {
      window.addEventListener(name, cancelJump, { capture: true, passive: true, signal: controller.signal });
    }
    const start = scroller.scrollTop;
    const started = performance.now();
    let foundAt = 0;
    let attemptedTop = null;
    let steps = 0;
    let timer;
    controller.signal.addEventListener('abort', () => clearTimeout(timer));

    function locate() {
      if (controller.signal.aborted) return;
      if (path() !== route || !scroller?.isConnected) {
        cancelJump();
        schedule();
        return;
      }
      const node = mounted.get(id);
      const now = performance.now();
      if (node?.isConnected) {
        if (!foundAt) {
          foundAt = now;
          view.panel.removeAttribute('aria-busy');
          const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
          const highlight = node.animate([
            { outline: '2px solid currentColor', outlineOffset: '4px' },
            { outline: '2px solid transparent', outlineOffset: '4px' }
          ], { duration: reduced ? 0 : 1300, easing: 'ease-out' });
          flash = highlight;
          highlight.onfinish = () => { if (flash === highlight) flash = null; };
        }
        // Correct late changes of height above the target for a bounded time.
        const delta = node.getBoundingClientRect().top - anchor();
        if (Math.abs(delta) > 1) scroller.scrollTop += delta;
        if (now - foundAt >= 600) {
          cancelJump();
          return;
        }
        timer = setTimeout(locate, 60);
        return;
      }
      if (now - started > 7000 || (foundAt && now - foundAt > 900)) {
        scroller.scrollTop = start;
        cancelJump();
        view.failed();
        schedule();
        return;
      }
      view.panel.setAttribute('aria-busy', 'true');
      // Retry the last measured offset first. If heights have shifted, walk
      // towards the requested ID, giving the host time to mount each window.
      const latest = entries.find(item => item.id === id);
      if (!latest) {
        cancelJump();
        schedule();
        return;
      }
      if (attemptedTop === null || Math.abs(latest.top - attemptedTop) > scroller.clientHeight) {
        attemptedTop = latest.top;
        scroller.scrollTop = latest.top - (anchor() - viewportTop());
        steps = 0;
      } else if (steps > 2) {
        const index = entries.findIndex(item => item.id === id);
        const line = anchor();
        let nearest = -1;
        let distance = Infinity;
        entries.forEach((item, i) => {
          const el = mounted.get(item.id);
          if (!el) return;
          const delta = Math.abs(el.getBoundingClientRect().top - line);
          if (delta < distance) {
            nearest = i;
            distance = delta;
          }
        });
        const up = nearest < 0 ? scroller.scrollTop > latest.top : index < nearest;
        scroller.scrollTop += scroller.clientHeight * (up ? -0.85 : 0.85);
      }
      steps++;
      timer = setTimeout(locate, 100);
    }
    locate();
  }

  thread.observe(view.panel, schedule);
  window.navigation?.addEventListener('currententrychange', () => schedule());
  window.addEventListener('popstate', () => schedule());
  document.addEventListener('scroll', event => {
    if (!scroller && !entries.length && event.target.closest?.('[data-app-action-timeline-scroll]')) schedule();
  }, { capture: true, passive: true });
  window.addEventListener('resize', () => schedule());
  window.addEventListener('pagehide', cancelJump);
  window.addEventListener('pageshow', () => schedule());
  schedule();
})();

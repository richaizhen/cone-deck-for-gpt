// Keep only the transcript viewport still. The browser owns the temporary
// frame, so no page screenshot, duplicate message DOM or extra permission is
// needed. Hold the presentation, never the update callback: ChatGPT must keep
// rendering virtual turns and receiving intersection events in the meantime.
function holdConeDeckViewport(root, scroller, capture = true) {
  let active = true;
  let transition;
  let captured = false;
  let finish;
  // On the current layout the absolute composer is a child of the scroll
  // area but positioned against its parent. Making the scroller itself a
  // transition root would move the composer outside the captured frame.
  const pane = scroller.parentElement;
  const surface = pane?.matches('[data-request-input-activity-root]') &&
    pane.clientWidth === scroller.clientWidth && pane.clientHeight === scroller.clientHeight &&
    getComputedStyle(scroller).position === 'static' ? pane : scroller;
  function release() {
    active = false;
    finish?.();
    if (captured) transition.skipTransition();
    surface.removeAttribute('data-cn-hold');
    root.removeAttribute('data-cn-hold');
  }
  function quiet() {
    if (!active) return;
    surface.removeAttribute('data-cn-hold');
    // On older browsers or after the host replaces the pane, suppress only
    // moving messages. Leave layout, the composer and the sidebar alone.
    const transcript = root.matches('[data-thread-find-target="conversation"], [data-chatgpt-conversation-selection-target]');
    root.dataset.cnHold = transcript && root !== scroller ? 'transcript' : 'turns';
  }
  async function freeze() {
    // Let the loading control paint before capturing the old frame. Starting
    // in the click task can leave the first composited frame blank.
    const { clientWidth, clientHeight } = scroller;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!active || !scroller.isConnected || !root.isConnected) return;
    if (surface.activeViewTransition || scroller.clientWidth !== clientWidth ||
        scroller.clientHeight !== clientHeight) return quiet();
    try {
      surface.dataset.cnHold = 'frame';
      transition = surface.startViewTransition();
      transition.updateCallbackDone.catch(quiet);
      transition.finished.then(quiet, quiet);
      transition.waitUntil(new Promise(resolve => { finish = resolve; }));
      await transition.ready;
      captured = true;
      if (!active) transition.skipTransition();
    } catch {
      transition?.skipTransition();
      quiet();
    }
  }
  if (capture && scroller !== document.scrollingElement && surface.startViewTransition &&
      typeof globalThis.ViewTransition?.prototype.waitUntil === 'function') {
    return { ready: freeze(), release };
  }
  quiet();
  return { release };
}

// One explicit pass over the current conversation. ChatGPT can both prepend
// older history and replace offscreen turns with spacers of estimated height.
async function indexConeDeckHistory(task, snapshot, returning) {
  const initial = snapshot();
  if (!initial) return 'partial';
  let { root, scroller } = initial;
  const { entries, mounted } = initial;
  const end = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const start = scroller.scrollTop;
  const bottomGap = end() - start;
  const pending = () => ConeDeckThread.historyPending(root);
  const initialHeight = scroller.scrollHeight;
  const hadEarlier = ConeDeckThread.hasEarlierIndicator(root);
  // After one successful scan ChatGPT usually removes the loader entirely.
  // Its absence alone cannot establish that the first message was reached.
  const rechecking = !pending() && task.previousHead && task.previousHead === entries[0]?.id;
  if (end() <= 1 && !pending()) return 'indexed';

  // Keep a message-relative bookmark. A fixed scrollTop no longer refers to
  // the same paragraph after loading history or measuring long answers.
  const visible = entries.filter(item => mounted.has(item.id));
  const bookmark = visible.findLast(item => item.top <= start + 108) || visible[0];
  const offset = bookmark ? bookmark.top - start : 0;
  const deadline = performance.now() + 90000;
  let partial = false;
  let unavailable = false;
  let restored = false;
  let collected = entries.length;
  const settledTurns = new Set();

  async function settle(ms) {
    // ChatGPT can briefly tear down the entire transcript, including its
    // scroll container. Only resume on the same conversation. Every probe
    // checks for a route change or explicit user interruption before writing.
    const retryUntil = performance.now() + 2200;
    do {
      await new Promise(resolve => ms === undefined ? requestAnimationFrame(resolve) : setTimeout(resolve, ms));
      const state = snapshot();
      if (state) {
        root = state.root;
        scroller = state.scroller;
        collected = state.entries.length;
        return state;
      }
      ms = 80;
    } while (performance.now() < retryUntil);
    unavailable = true;
    throw new Error('Transcript unavailable');
  }

  // An upload can mount well after its caption without resizing the turn.
  // Give newly seen text a longer window, ending as soon as media appears.
  // Do not pay for it again on every overlap or for an ever-changing pane.
  async function waitForUploads(deferred) {
    const limit = performance.now() + 400;
    while (!task.stop && performance.now() < limit) {
      const now = performance.now();
      let left = 0;
      for (const {key, since, textOnly, firstId} of task.rendered) {
        if (firstId === deferred || settledTurns.has(key)) continue;
        const remaining = since + (textOnly ? 180 : 75) - now;
        if (remaining <= 0) settledTurns.add(key);
        else left = Math.max(left, remaining);
      }
      if (!left) return true;
      await settle(Math.min(left, 20));
    }
    return false;
  }

  const viewportTop = () => scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  function boxes() {
    const origin = viewportTop();
    // Empty virtual wrappers can cover many screens. Only skip blocks whose
    // prompts were actually collected. The live map is refreshed on each scan.
    const blocks = new Set();
    for (const item of mounted.values()) {
      const block = item.closest('[data-virtualized-turn]');
      if (block) blocks.add(block);
    }
    return Array.from(blocks, node => {
      const rect = node.getBoundingClientRect();
      return { node, top: rect.top - origin, bottom: rect.bottom - origin };
    }).filter(box => box.bottom > box.top);
  }

  // ChatGPT removes its leading loader after prepending the oldest batch.
  // Only trust that change if we gained real prompts and the first indexed
  // block is flush with the list. A virtual spacer is not a loaded prompt.
  const listSelector = '[data-virtualized-turns-below="true"]';
  function loadedHead() {
    if (root !== initial.root) return null;
    if (!rechecking && (!hadEarlier || scroller.scrollHeight <= initialHeight || collected <= entries.length)) return null;
    const [id, item] = mounted.entries().next().value || [];
    if (rechecking && id !== task.previousHead) return null;
    const first = item?.closest('[data-virtualized-turn]');
    const list = first?.closest(listSelector);
    if (!list) return null;
    const rect = first.getBoundingClientRect();
    const top = rect.top - viewportTop();
    if (!rect.height || top < -1 || top > scroller.clientHeight / 2) return null;
    return Math.abs(rect.top - list.getBoundingClientRect().top) <= 1 ? id : null;
  }

  function centerBlock() {
    const center = scroller.clientHeight / 2;
    return boxes().find(box => box.top <= center + 24 && box.bottom >= center - 24);
  }

  async function waitForWindow(down) {
    // A scroll event can precede the actual render by several frames. Move
    // up early on stable bounds, but keep the full verification window on
    // the way back. Attachments can mount a few frames after their caption
    // without changing the height of a long answer.
    if (!down && root.querySelector(listSelector)) {
      const until = performance.now() + 75;
      let previous;
      do {
        await settle();
        const box = centerBlock();
        if (box && box.node === previous?.node && box.top === previous.top && box.bottom === previous.bottom) return;
        previous = box;
      } while (!task.stop && performance.now() < until);
    } else {
      await settle(75);
    }
    for (let retry = 0; retry < 5 && !task.stop && !centerBlock(); retry++) {
      if (mounted.size && !root.querySelector('[data-virtualized-turn], [data-virtualized-turns-below]')) break;
      await settle(60);
    }
    if (down && root.querySelector('[data-virtualized-turn]')) await waitForUploads();
  }

  // The flex column holds the rendered turns. Its parent includes the
  // virtual spacers, so the bottom is a reference even between batches.
  function virtualWindow() {
    if (root !== initial.root || scroller !== initial.scroller) return null;
    const blocks = new Map();
    for (const [id, item] of mounted) {
      const node = item.closest('[data-virtualized-turn]');
      if (!node) return null;
      if (!blocks.has(node)) blocks.set(node, []);
      blocks.get(node).push({id, item});
    }
    const column = blocks.keys().next().value?.parentElement;
    const list = column?.parentElement;
    if (!list || !root.contains(list)) return null;
    const style = getComputedStyle(column);
    if (style.display !== 'flex' || style.flexDirection !== 'column') return null;
    const bounds = list.getBoundingClientRect();
    const turns = [];
    for (const [node, items] of blocks) {
      if (node.parentElement !== column) return null;
      const rect = node.getBoundingClientRect();
      if (!rect.height || rect.bottom > bounds.bottom + 1 || rect.top < bounds.top - 1) return null;
      // Distances increase upwards from the end of the entire list.
      turns.push({node, items, start: bounds.bottom - rect.bottom, end: bounds.bottom - rect.top});
    }
    return {
      turns, bounds, moreBelow: list.matches(listSelector),
      bottom: scroller.scrollTop + bounds.bottom - viewportTop()
    };
  }

  // Trigger older history first, then use the network wait to verify the
  // already available turns. Each window overlaps the verified suffix by one
  // real user turn. Any uncertainty falls back to the normal two passes.
  async function verifyWhileLoading() {
    if (!hadEarlier && !rechecking) return false;
    const width = scroller.clientWidth;
    const height = scroller.clientHeight;
    let view = virtualWindow();
    if (!view || view.bounds.height <= height || (!view.moreBelow && view.turns.at(-1).start > 1)) return false;
    task.fromEnd = true;
    let edge = 0;
    let anchorId;
    let anchorStart = 0;
    const checked = new Map();
    const current = () => !task.stop && width === scroller.clientWidth && height === scroller.clientHeight
      ? virtualWindow() : null;
    function move(top) {
      if (Math.abs(top - scroller.scrollTop) > 1) scroller.scrollTo({top, behavior: 'instant'});
    }

    function overlap(turns) {
      if (!anchorId) return turns.length - 1;
      return turns.findIndex(turn => turn.items.some(item => item.id === anchorId));
    }
    function hasNext(candidate) {
      if (!candidate) return false;
      return anchorId ? overlap(candidate.turns) > 0 : candidate.turns.at(-1).start <= 1;
    }
    function record(turn, bounds) {
      for (let i = turn.items.length - 1; i >= 0; i--) {
        const {id, item} = turn.items[i];
        checked.set(id, bounds.bottom - item.getBoundingClientRect().top);
      }
    }
    function extend({turns, bounds}, deferred) {
      const index = overlap(turns);
      if (index < 0 || (anchorId && index === 0) || Math.abs(turns[index].start - anchorStart) > 1) return false;
      for (let i = index; i >= 0; i--) {
        const turn = turns[i];
        if (i < index) {
          const newer = turns[i + 1];
          const gap = turn.start - newer.end;
          if (turn.node.nextElementSibling !== newer.node || gap < -1 || gap > 24) return false;
        }
        // An overlap is only a position until it has been observed again.
        // Never count a deferred turn towards completion in this window.
        if (i === 0 && deferred) continue;
        if (i < index && turn.items.some(({id}) => checked.has(id))) return false;
        record(turn, bounds);
      }
      anchorId = turns[0].items[0].id;
      anchorStart = turns[0].start;
      edge = turns[0].end;
      return true;
    }

    // The measured IDs were inserted in reverse reading order. Require
    // every part, in order, at its independently measured scroll position.
    function complete(measured) {
      if (!measured || pending() || Math.abs(measured.bounds.height - edge) > 1) return false;
      const state = snapshot();
      if (!state || checked.size !== state.entries.length) return false;
      let i = checked.size;
      for (const [id, depth] of checked) {
        const item = state.entries[--i];
        if (item.id !== id || Math.abs(measured.bottom - depth - item.top) > 1) return false;
      }
      return true;
    }

    // Measuring a tall answer can move the page away from the top before
    // ChatGPT's intersection observer fires. Recheck the real first turn.
    let triggerWait = 60;
    let requestedHead;
    async function reachTop() {
      const started = performance.now();
      let until = started + 500;
      while (!task.stop && performance.now() < until && performance.now() < deadline) {
        const previousCount = collected;
        const previousHeight = scroller.scrollHeight;
        move(0);
        await settle();
        // A previously mounted first turn can look correct before the
        // scroll handler has fired its delayed intersection callback.
        if (scroller.scrollTop <= 1 && pending()) await settle(triggerWait);
        // React can spend an entire probe rendering an arriving batch.
        // Allow a fresh seek only on progress, with a bounded overall wait.
        if (collected > previousCount || scroller.scrollHeight !== previousHeight) {
          until = Math.min(started + 1800, performance.now() + 500);
        }
        if (scroller.scrollTop > 1) continue;
        const top = current();
        if (top && Math.abs(top.turns[0].end - top.bounds.height) <= 1) {
          requestedHead = top.turns[0].items[0].id;
          return top;
        }
        // The page is still rendering the previous section. Allow for the
        // same delay on subsequent triggers in this conversation.
        triggerWait = Math.min(triggerWait * 2, 150);
      }
      return null;
    }

    async function verifyNext() {
      const position = windowBottom => {
        if (!anchorId) return end();
        // On the final short set of spacers, let the viewport include
        // the first prompt too. Still require the same real overlapping ID.
        const boundary = windowBottom - edge;
        const overlap = boundary < height * 2 && !pending() ? 24 : height * 0.22;
        return Math.max(0, boundary - height + overlap);
      };
      let listHeight = view.bounds.height;
      let corrections = 0;
      if (!hasNext(view)) move(position(view.bottom));
      // Start the attachment grace period after the next turn appears.
      // A stable block height alone can still mean only the caption is ready.
      const until = performance.now() + 480;
      do {
        await settle();
        const next = current();
        if (!hasNext(next)) {
          // A placeholder can expand by thousands of pixels before the
          // host adjusts the scroll position. Seek the same overlap again
          // from the new bottom. No turn is skipped or counted here.
          if (next && Math.abs(next.bounds.height - listHeight) > 1 && corrections < 3) {
            listHeight = next.bounds.height;
            corrections++;
            move(position(next.bottom));
          }
          continue;
        }
        // Only defer an overlap. It cannot contribute a single entry until
        // the next window contains the same ID and finishes the upload wait.
        // A caption may gain an upload in front of it during the scroll.
        const oldest = task.rendered[0];
        const candidate = next.turns[0];
        const canDefer = anchorId && oldest && oldest.firstId === candidate.items[0].id &&
          (candidate.end < next.bounds.height - 1 || !pending());
        const deferred = canDefer ? oldest.firstId : undefined;
        if (!await waitForUploads(deferred)) return false;
        view = current();
        // A batch may replace the window during the wait. Each replacement
        // gets its own render time before we validate the current overlap.
        if (!hasNext(view)) continue;
        if (deferred && view.turns[0].items[0].id !== deferred) continue;
        return extend(view, deferred);
      } while (!task.stop && performance.now() < until);
      return false;
    }

    // The initial window can contain several complete turns. Leaving it
    // makes the page discard them, even if we immediately scroll back.
    // Use the same attachment, adjacency and bottom checks as every other
    // window. The next step still has to overlap this one by a real turn.
    if (!view.moreBelow) {
      if (!await waitForUploads()) return false;
      view = current();
      if (!view || view.moreBelow || !extend(view)) return false;
    }
    // When repeating the operation, verify every overlap again on the
    // way up. No request needs to be triggered before checking the end.
    if (hadEarlier) view = await reachTop();
    while (view && !task.stop && performance.now() < deadline) {
      if (view.bounds.height > edge + 1) {
        // A batch can arrive mid-check. Once we have covered its former
        // head, trigger the next request before inspecting the new turns.
        if (pending() && (checked.has(requestedHead) || requestedHead === anchorId)) {
          view = await reachTop();
          if (!view || checked.has(requestedHead)) return false;
        }
        if (!await verifyNext()) return false;
        continue;
      }
      if (Math.abs(view.bounds.height - edge) > 1) return false;
      // Do not start another timed seek when the same verified head is
      // still at the top and its history request is already in flight.
      if (scroller.scrollTop > 1 || anchorId !== requestedHead) view = await reachTop();
      // Don't discard the verified suffix on a slow response. Wait until
      // the same first retry boundary as the full scan.
      const until = performance.now() + 3200;
      while (view && pending() && view.bounds.height <= edge + 1 && performance.now() < until) {
        await settle(16);
        view = current();
      }
      if (!view) return false;
      if (view.bounds.height > edge + 1) continue;
      if (scroller.scrollTop > 1 || pending()) return false;
      // The last overlap is the actual head. Wait for its attachments
      // while at the top, so returning there doesn't cost a second render.
      if (!checked.has(anchorId)) {
        if (!await waitForUploads()) return false;
        view = current();
        if (!view || overlap(view.turns) !== 0 || scroller.scrollTop > 1 ||
            Math.abs(view.turns[0].start - anchorStart) > 1) return false;
        record(view.turns[0], view.bounds);
        anchorId = view.turns[0].items[0].id;
      }
      if (loadedHead() !== anchorId || !complete(view)) return false;
      await restore(true);
      // A later batch may appear as the original window remounts.
      if (task.stop || partial) return true;
      if (!complete(current())) return false;
      task.verifiedHead = anchorId;
      return true;
    }
    return false;
  }

  // Skip only contiguous, already mounted turns. A single long response may
  // cover dozens of screens. Leave overlap at each unmeasured boundary.
  function nextPosition(down) {
    const height = scroller.clientHeight;
    const turns = boxes();
    let edge = down ? height : 0;
    for (const box of down ? turns : turns.reverse()) {
      if (box.top <= edge + 24 && box.bottom >= edge - 24) {
        edge = down ? Math.max(edge, box.bottom) : Math.min(edge, box.top);
      }
    }
    return scroller.scrollTop + edge - height * (down ? 0.22 : 0.78);
  }

  async function walk(down) {
    let blocked = 0;
    let quietSince = 0;
    let atTopHeight = 0;
    let head = null;
    let atTopCount = 0;
    let waitStart = 0;
    let waitCount = -1;
    let retries = 0;
    const retryAt = [3200, 8000];
    while (!task.stop && performance.now() < deadline) {
      const before = scroller.scrollTop;
      const height = scroller.scrollHeight;
      if (down && pending()) return; // A late batch requires another pass up.
      if (!down && before <= 1) {
        const now = performance.now();
        if (pending()) {
          // A stable height alone does not mean the server is done. If the
          // host missed an intersection, leave the trigger area and re-enter
          // it. Only make two attempts per stalled batch, never fetch directly.
          quietSince = 0;
          if (collected !== waitCount) {
            waitStart = now;
            waitCount = collected;
            retries = 0;
          }
          const elapsed = now - waitStart;
          if (elapsed >= 16000) break;
          if (retries < retryAt.length && elapsed >= retryAt[retries] && end() > 1) {
            retries++;
            scroller.scrollTo({top: Math.min(end(), scroller.clientHeight * 3), behavior: 'instant'});
            await settle(160);
            continue;
          }
        } else {
          const first = loadedHead();
          if (!quietSince || atTopHeight !== height || atTopCount !== collected || first !== head) quietSince = now;
          atTopHeight = height;
          atTopCount = collected;
          head = first;
          if (now - quietSince >= (head ? 250 : 1800)) return;
        }
        await settle(100);
        continue;
      }
      if (down && end() - before <= 1) {
        // For readers who started at the end, confirm the bookmark and
        // the settled bottom in the same interval.
        const atBookmark = bottomGap <= 3 && mounted.has(bookmark?.id);
        await settle(atBookmark ? 255 : 180);
        if (end() - scroller.scrollTop <= 1 && height === scroller.scrollHeight && mounted.size) {
          restored = atBookmark && mounted.has(bookmark.id) && !pending();
          return;
        }
        continue;
      }
      quietSince = 0;
      const destination = Math.min(end(), Math.max(0, nextPosition(down)));
      scroller.scrollTo({ top: destination, behavior: 'instant' });
      await waitForWindow(down);
      const stuck = Math.abs(scroller.scrollTop - before) < 1 && height === scroller.scrollHeight;
      blocked = stuck ? blocked + 1 : 0;
      if (blocked >= 3) break;
    }
    partial = !task.stop;
  }

  async function restore(verified = false) {
    if (!verified) returning();
    // Recheck the bookmark after the host has remounted the original window.
    let state = await settle(0);
    let stableHeight;
    let stableSince = 0;
    for (let attempt = 0; attempt < 8; attempt++) {
      const item = bookmark && state.entries.find(entry => entry.id === bookmark.id);
      const target = bottomGap <= 3 ? end() : item ? item.top - offset : end() - bottomGap;
      const top = Math.min(end(), Math.max(0, target));
      if (Math.abs(top - scroller.scrollTop) > 1) {
        scroller.scrollTo({ top, behavior: 'instant' });
        stableHeight = undefined;
        if (verified) {
          // Check stability during the remount, including the time Chrome
          // spends rendering the original paragraph.
          stableHeight = scroller.scrollHeight;
          stableSince = performance.now();
          const until = performance.now() + 220;
          do {
            state = await settle();
            if (stableHeight !== scroller.scrollHeight) {
              stableHeight = scroller.scrollHeight;
              stableSince = performance.now();
            }
          } while (!state.mounted.has(bookmark?.id) && performance.now() < until);
          continue;
        }
      } else if (verified && state.mounted.has(bookmark?.id) && !pending()) {
        if (stableHeight !== scroller.scrollHeight) {
          stableHeight = scroller.scrollHeight;
          stableSince = performance.now();
        }
        const remaining = 85 - (performance.now() - stableSince);
        if (remaining <= 0 && attempt >= 2) return;
        state = await settle(remaining > 16 ? remaining : undefined);
        continue;
      } else if (attempt >= 3 && (bottomGap <= 3 || !item || state.mounted.has(item.id))) {
        return;
      } else {
        stableHeight = undefined;
      }
      state = await settle(85);
    }
    partial = true;
  }

  try {
    restored = await verifyWhileLoading();
    task.fromEnd = false;
    if (!restored) {
      do {
        task.forward = false;
        await walk(false);
        if (task.stop || partial) break;
        // Going up alone misses turns inside newly expanded virtual spacers.
        task.forward = true;
        await walk(true);
      } while (!task.stop && !partial && pending());
    }
  } finally {
    if (!restored && !task.controller.signal.aborted && !unavailable) await restore();
  }
  return task.stop ? 'stopped' : partial || pending() ? 'partial' : 'indexed';
}

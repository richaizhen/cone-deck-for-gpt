// Load the real MV3 package into a temporary Chromium profile. All pages are local fixtures.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const manifest = require('../manifest.json');
const extension = path.resolve(__dirname, '..');
let context;
let page;
const errors = [];

before(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport: { width: 1424, height: 608 },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension]
  });
  context.setDefaultTimeout(3500);
  await context.route('**/*', route => route.abort());
});
beforeEach(async t => {
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors.splice(0), []);
  });
});
after(async () => { await context?.close(); });

const panel = '#cn-panel';
const row = panel + ' .cn-item';
const search = panel + ' .cn-search';
const collapseButton = panel + ' .cn-collapse';
const expandButton = panel + ' .cn-expand';
const themeTrigger = panel + ' .cn-theme-trigger';
const themeMenu = panel + ' [role="menu"]';
const themeItem = themeMenu + ' [role="menuitemradio"]';
const rail = panel + ' .cn-rail';
const dot = panel + ' .cn-dot';
const region = '[data-app-action-timeline-scroll][role="region"]';
const root = region + ' [data-thread-find-target]';
const locales = {
  en: {search:'Search prompts', file:'Attachment', image:'Image upload', video:'Video upload', themes:['Light','Match page','Dark'], theme:'Theme', load:'Load all', stop:'Stop'},
  'zh-CN': {search:'搜索我的提问', file:'附件', image:'上传的图片', video:'上传的视频', themes:['浅色','跟随网页','深色'], theme:'主题', load:'加载全部', stop:'停止'},
  'zh-TW': {search:'搜尋我的提問', file:'附件', image:'上傳的圖片', video:'上傳的影片', themes:['淺色','跟隨網頁','深色'], theme:'主題', load:'載入全部', stop:'停止'}
};
const turn = (id, text, attachment = '') => `
  <div data-virtualized-turn><div data-turn-key="${id}"><div data-content-search-turn-key="fallback-turn-0">
    <div data-chatgpt-search-unit-key="fallback-turn-0:0:user" data-chatgpt-search-message-ids="${id}">
      ${attachment}
      <div data-content-search-unit-key="fallback-turn-0:0:user">
        ${text ? `<div data-user-message-bubble="true" data-user-message-has-prompt="true">
          <div data-search-result-target><div class="whitespace-pre-wrap">${text}</div></div></div>` : ''}
        <button>Edit</button>
      </div>
    </div>
    <div data-chatgpt-search-unit-key="fallback-turn-0:2:assistant"><p>Answer</p></div>
  </div></div></div>`;
const timeline = (content, id = 'one') => `
  <div data-app-action-timeline-scroll role="region" data-transcript-hidden="false">
    <div data-thread-user-message-navigation-content="true">
      <div data-thread-find-target="conversation" data-chatgpt-conversation-selection-target="${id}">${content}</div>
    </div>
    <div contenteditable="true" role="textbox">Draft text</div>
  </div>`;
async function open(main, url = '/g/g-p-project/c/one', lang = 'zh-CN') {
  const html = `<!doctype html><html data-theme="dark" class="chatgpt-theme" lang="${lang}">
  <meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;background:#181818;color:white;font:15px sans-serif}
    aside{width:240px;float:left}main{margin-left:240px}
    [data-app-action-timeline-scroll],.scroll{overflow-y:auto;height:100vh}
    [data-thread-find-target],.column{max-width:768px;margin:auto;padding:80px 0 300px}
    [data-turn-key],article{min-height:480px}
    [data-user-message-bubble]{border-radius:15px;background:#333;padding:12px;width:fit-content;margin-left:auto}
    @media(max-width:800px){aside{display:none}main{margin-left:0}}
  </style><body><aside><a href="/c/two">Other chat</a></aside>
  <main>${main}</main></body></html>`;
  await page.route('https://chatgpt.com/**', route => route.fulfill({contentType:'text/html', body:html}));
  await page.goto('https://chatgpt.com' + url);
  await page.locator(panel).waitFor({state:'attached'});
}
async function waitRows(n) {
  await page.waitForFunction(([sel,n]) => document.querySelectorAll(sel).length === n, [row,n]);
}
async function labels() { return page.locator(row + ' .cn-text').allTextContents(); }
async function panelLocale() {
  const lang = await page.locator(panel).getAttribute('lang');
  assert.ok(Object.hasOwn(locales,lang), 'Unsupported panel language: ' + lang);
  return locales[lang];
}
async function expandIfNeeded() {
  if (await page.locator(rail).isVisible()) await page.locator(expandButton).click();
}
async function startHistoryLoad() {
  await expandIfNeeded();
  await page.locator(panel + ' .cn-load').click();
  await page.locator(panel + '[data-indexing]').waitFor();
}
async function waitHistoryEnd() {
  await page.locator(panel + '[data-indexing]').waitFor({state:'detached',timeout:15000});
  assert.equal(await page.locator('[data-cn-hold]').count(), 0, 'history left the viewport covered');
}
async function paint() {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

// Some Chrome capture paths temporarily resize the chat for a clipped shot.
// Take the normal viewport first. Crop the resulting PNG offscreen so that
// changes in the navigator (progress, spinner, etc.) do not affect the test.
async function readingArea() {
  const screenshot = await page.screenshot({ fullPage: false });
  return page.evaluate(async png => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 810;
    canvas.height = 550;
    canvas.getContext('2d').drawImage(image, -560, 0);
    return canvas.toDataURL();
  }, screenshot.toString('base64'));
}

test('MV3 injects only the navigator and leaves the sidebar and draft alone', async () => {
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.deepEqual(manifest.content_scripts[0].js, ['content.js','panel.js','history.js','navigator.js']);
  await open('<div role="dialog">' + turn('modal','Aside') + '</div>', '/');
  assert.equal(await page.locator(panel).isVisible(), false);
  await page.locator('main').evaluate((e, html) => e.insertAdjacentHTML('beforeend', html), timeline(turn('a','第一条')));
  await waitRows(1);
  assert.deepEqual(await labels(), ['第一条']);
  assert.equal(await page.locator(panel).getAttribute('data-version'), manifest.version);
  assert.equal(await page.locator('aside').innerHTML(), '<a href="/c/two">Other chat</a>');
  assert.equal(await page.locator('[contenteditable]').textContent(), 'Draft text');
  assert.equal(await page.locator('#cd-organizer-root').count(), 0);
  assert.equal(await page.locator('[data-cn-msg-id]').count(), 0);
});

test('the navigator omits the title, count and brand, and ignores the page language', async () => {
  const conversation = timeline(turn('a','Original text'));
  await open(conversation, '/c/one', 'zh-CN');
  await waitRows(1);
  const locale = await panelLocale();
  await open(conversation, '/c/one', 'en');
  await waitRows(1);
  await expandIfNeeded();
  assert.equal(await panelLocale(), locale);
  const nav = page.locator(panel);
  assert.equal(await nav.locator('.cn-heading, .cn-count, .cn-brand, a').count(), 0);
  assert.doesNotMatch(await nav.innerText(), /conelab\.ai|对话导航|對話導覽|Conversation/i);
  const input = page.locator(search + ' input');
  assert.equal(await input.getAttribute('placeholder'), locale.search);
  assert.equal(await input.getAttribute('aria-label'), locale.search);
  const trigger = page.locator(themeTrigger);
  const load = nav.locator('.cn-load');
  assert.equal(await nav.locator('.cn-footer button:visible').count(), 2);
  assert.equal(await load.innerText(), locale.load);
  assert.equal(await load.evaluate(el => getComputedStyle(el).opacity), '1');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await trigger.getAttribute('aria-haspopup'), 'menu');
  assert.equal(await trigger.getAttribute('aria-controls'), await page.locator(themeMenu).getAttribute('id'));
  assert.ok(await page.locator(themeMenu).isHidden());
  const left = await load.boundingBox();
  const right = await trigger.boundingBox();
  assert.ok(left.x + left.width < right.x && left.y === right.y);
  assert.ok([left,right].every(b => b.height >= 24 && b.width >= 24));
  const collapse = page.locator(collapseButton);
  assert.ok(await collapse.isVisible());
  await input.fill('missing');
  assert.ok(await collapse.isVisible());
  assert.ok(await nav.locator('.cn-empty').isVisible());
  await nav.locator('.cn-search button:visible').click();
  await waitRows(1);
  assert.equal(await input.inputValue(), '');
  await input.press('Escape');
  await page.locator(rail).waitFor();
  await expandIfNeeded();
});

test('sidebar toggles stay aligned and preserve the search independently of the clear button', async () => {
  await open(timeline(turn('a','Alpha') + turn('b','Beta') + turn('c','Gamma')));
  await waitRows(3);
  await expandIfNeeded();
  const input = page.locator(search + ' input');
  const collapse = page.locator(collapseButton);
  const expand = page.locator(expandButton);
  const field = await page.locator(search).boundingBox();
  const target = await collapse.boundingBox();
  assert.ok(target.x > field.x + field.width);
  assert.ok(target.width >= 28 && target.height >= 28);
  assert.equal(await collapse.getAttribute('aria-expanded'), 'true');
  await input.fill('beta');
  await waitRows(1);
  const clear = await page.locator(search + ' button:visible').boundingBox();
  assert.ok(clear.x + clear.width < target.x);
  assert.deepEqual(await collapse.boundingBox(), target);
  await collapse.click();
  await expand.waitFor();
  assert.equal(await expand.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator(dot).count(), 3);
  assert.deepEqual(await expand.boundingBox(), target);
  assert.ok(await expand.evaluate(el => el.matches(':focus')));
  await expand.press('Enter');
  assert.ok(await input.evaluate(el => el.matches(':focus')));
  assert.equal(await input.inputValue(), 'beta');
  assert.deepEqual(await labels(), ['Beta']);
  await input.press('Escape');
  await waitRows(3);
  assert.equal(await page.locator(region).evaluate(el => el.scrollTop), 0);
});

test('sidebar icons are quiet at rest and show feedback on hover and keyboard focus', async () => {
  await open(timeline(turn('a','Alpha') + turn('b','Beta')));
  await waitRows(2);
  await expandIfNeeded();
  const appearance = button => button.evaluate(el => {
    const style = getComputedStyle(el);
    return {color:style.color, background:style.backgroundColor};
  });
  const collapse = page.locator(collapseButton);
  const expand = page.locator(expandButton);
  const rest = await appearance(collapse);
  assert.equal(rest.background, 'rgba(0, 0, 0, 0)');
  await collapse.hover();
  const hover = await appearance(collapse);
  assert.notEqual(hover.color, rest.color);
  assert.notEqual(hover.background, rest.background);
  await page.mouse.move(0, 0);
  await page.locator(search + ' input').press('Tab');
  assert.ok(await collapse.evaluate(el => el.matches(':focus-visible')));
  assert.deepEqual(await appearance(collapse), hover);
  await page.keyboard.press('Space');
  await expand.waitFor();
  assert.ok(await expand.evaluate(el => el.matches(':focus-visible')));
  await expand.blur();
  assert.deepEqual(await appearance(expand), rest);
  const pins = await page.locator(dot).evaluateAll(buttons => buttons.map(button => {
    const pin = getComputedStyle(button, '::before');
    return {size:pin.width, color:pin.backgroundColor};
  }));
  assert.equal(pins[0].size, pins[1].size);
  assert.notEqual(pins[0].color, pins[1].color);
  const icon = await expand.locator('svg').boundingBox();
  const first = await page.locator(dot).first().boundingBox();
  const next = await page.locator(dot).nth(1).boundingBox();
  const pitch = next.y - first.y;
  assert.equal(pitch, 18);
  const distance = first.y + first.height / 2 - (icon.y + icon.height / 2);
  assert.ok(distance > pitch && distance <= pitch * 1.4, 'keep the first dot close to the toggle');
  await expand.hover();
  assert.deepEqual(await appearance(expand), hover);
  await expand.click();
});

test('Chrome UI language takes priority, with a browser-language fallback outside extensions', async () => {
  // On about:blank, exercise the real panel without modifying the browser or relying
  // on which Chromium UI language packs are installed on this machine.
  const source = readFileSync(path.join(extension, 'panel.js'), 'utf8');
  await page.addScriptTag({content: `window.mountPanel = (chrome, navigator) => {
    ${source}
    const view = createConeDeckPanel({}, () => {});
    document.body.replaceChildren(view.panel);
    view.render(['file','image','video'].map(kind => ({id:kind, kind, count:1})));
  };`});
  for (const [ui, browser, host, expected] of [
    ['en-US', 'zh-CN', 'zh-CN', 'en'],
    ['zh-CN', 'en-US', 'en', 'zh-CN'],
    ['zh-HK', 'en-US', 'en', 'zh-TW'],
    ['zh-Hant', 'zh-CN', 'en', 'zh-TW'],
    ['fr-FR', 'zh-CN', 'zh-CN', 'en'],
    [null, 'zh-TW', 'en', 'zh-TW'],
    [null, 'zh_Hant_MO', 'en', 'zh-TW'],
    [null, 'zh-SG', 'en', 'zh-CN'],
    [null, 'fr-FR', 'zh-CN', 'en']
  ]) {
    await page.evaluate(({ui,browser,host}) => {
      document.documentElement.lang = host;
      const chrome = ui ? {i18n:{getUILanguage:() => ui}} : undefined;
      window.mountPanel(chrome, {language:browser});
    }, {ui,browser,host});
    const locale = locales[expected];
    assert.equal(await page.locator(panel).getAttribute('lang'), expected, ui || browser);
    assert.equal(await page.locator(search + ' input').getAttribute('placeholder'), locale.search);
    assert.deepEqual(await labels(), [locale.file, locale.image, locale.video]);
    assert.equal(await page.locator(themeTrigger).getAttribute('aria-label'), locale.theme + ' · ' + locale.themes[1]);
    assert.equal(await page.locator(panel + ' .cn-load').innerText(), locale.load);
    assert.equal(await page.locator(themeMenu).getAttribute('aria-label'), locale.theme);
    assert.deepEqual(await page.locator(themeItem).allTextContents(), locale.themes);
    assert.deepEqual(await page.locator(themeItem).evaluateAll(
      els => els.map(el => el.getAttribute('aria-label'))), locale.themes);
  }
});

test('the theme menu supports keyboard selection, dismisses predictably and preserves the filter', async () => {
  await open(timeline(turn('a','Alpha') + turn('b','Beta') + turn('c','Gamma')));
  await waitRows(3);
  await expandIfNeeded();
  const input = page.locator(search + ' input');
  const trigger = page.locator(themeTrigger);
  const menu = page.locator(themeMenu);
  const checked = page.locator(themeItem + '[aria-checked=true]');
  const focused = () => page.locator(themeItem + ':focus').getAttribute('value');
  const press = key => page.keyboard.press(key);
  const scroll = () => page.locator(region).evaluate(el => el.scrollTop);
  await page.locator(region).evaluate(el => el.scrollTop = 525);
  await input.fill('beta');
  await waitRows(1);
  const before = await page.locator(panel).boundingBox();
  await trigger.press('Enter');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(await checked.getAttribute('value'), 'system');
  assert.equal(await focused(), 'light');
  await press('ArrowUp');
  assert.equal(await focused(), 'dark');
  await press('ArrowDown');
  assert.equal(await focused(), 'light');
  await press('End');
  assert.equal(await focused(), 'dark');
  await press('Home');
  assert.equal(await focused(), 'light');
  await press('Escape');
  assert.ok(await menu.isHidden());
  assert.ok(await trigger.evaluate(el => el.matches(':focus')));
  assert.equal(await page.locator(panel).getAttribute('data-theme'), 'system');
  await press('ArrowUp');
  assert.equal(await focused(), 'dark');
  await press('Space');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await checked.getAttribute('value'), 'dark');
  assert.equal(await page.locator(panel).getAttribute('data-theme'), 'dark');
  assert.ok(await trigger.evaluate(el => el.matches(':focus')));
  await press('ArrowDown');
  await press('Shift+Tab');
  assert.ok(await menu.isHidden());
  assert.ok(await page.locator(panel + ' .cn-load').evaluate(el => el.matches(':focus')));
  await trigger.click();
  await trigger.click();
  assert.ok(await menu.isHidden());
  await trigger.click();
  await page.mouse.click(80,120);
  assert.ok(await menu.isHidden());
  await trigger.click();
  await menu.locator('button[value=system]').click();
  assert.equal(await input.inputValue(), 'beta');
  assert.deepEqual(await labels(), ['Beta']);
  assert.equal(await scroll(), 525);
  assert.deepEqual(await page.locator(panel).boundingBox(), before);
  assert.equal(await page.locator(panel + '[data-indexing]').count(), 0);
});

test('theme choices all inherit the active panel colors despite global ChatGPT color-scheme rules', async () => {
  await open(timeline(turn('a','Alpha')));
  await waitRows(1);
  await expandIfNeeded();
  await page.addStyleTag({content:'[data-theme=light]{color-scheme:light}[data-theme=dark]{color-scheme:dark}'});
  const trigger = page.locator(themeTrigger);
  const menu = page.locator(themeMenu);
  const locale = await panelLocale();
  for (const [choice, pageScheme, expected] of [[1,'dark','dark'],[0,'dark','light'],[2,'light','dark'],[1,'light','light']]) {
    await page.evaluate(s => document.documentElement.dataset.theme = s, pageScheme);
    await trigger.click();
    await menu.getByRole('menuitemradio',{name:locale.themes[choice],exact:true}).click();
    await trigger.click();
    const ink = await page.locator(panel).evaluate(el => getComputedStyle(el).color);
    const actual = await page.locator(themeItem).evaluateAll(items => items.map(item => [
      getComputedStyle(item).colorScheme, getComputedStyle(item.querySelector('.cn-theme-label')).color
    ]));
    assert.deepEqual(actual, Array(3).fill([expected, ink]));
    assert.equal(await page.locator('html').getAttribute('data-theme'), pageScheme);
    await page.keyboard.press('Escape');
  }
});

test('the theme popover stays on screen for a single result and closes on compact mode or route change', async () => {
  await open(timeline(turn('a','Alpha')));
  await waitRows(1);
  await expandIfNeeded();
  const trigger = page.locator(themeTrigger);
  const menu = page.locator(themeMenu);
  for (const [width,height] of [[1416,610],[390,736],[330,260]]) {
    await page.setViewportSize({width,height});
    await paint();
    if (width === 390) {
      assert.ok(await menu.isHidden());
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    }
    await expandIfNeeded();
    await trigger.click();
    const box = await menu.boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
    const button = await trigger.boundingBox();
    if (height >= 500) assert.ok(box.y > button.y + button.height);
    else assert.ok(box.y + box.height < button.y);
    for (const option of await page.locator(themeItem).all()) {
      assert.ok(await option.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.height >= 24 && el.scrollWidth === el.clientWidth &&
          el.contains(document.elementFromPoint(r.left + r.width/2, r.top + r.height/2));
      }));
    }
    if (width === 390) await page.keyboard.press('Escape');
  }
  await page.locator('main').evaluate((main,html) => {
    history.pushState({},'','/c/two');
    main.innerHTML = html;
  },timeline(turn('b','New chat'),'two'));
  await page.waitForFunction(sel => document.querySelector(sel)?.hidden, themeMenu);
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(await labels(), ['New chat']);
  await page.setViewportSize({width:1424,height:608});
});

test('theme menu Escape does not stop indexing and the whole load button stays usable as Stop', async () => {
  await open(timeline(earlierMarker + turn('a','Alpha') + turn('b','Beta')));
  await waitRows(2);
  await expandIfNeeded();
  const load = page.locator(panel + ' .cn-load');
  const trigger = page.locator(themeTrigger);
  const locale = await panelLocale();
  const before = await load.boundingBox();
  const hit = () => page.mouse.click(before.x + before.width - 6, before.y + before.height/2);
  await hit();
  await page.locator(panel + '[data-indexing]').waitFor();
  assert.equal(await load.innerText(), locale.stop);
  assert.deepEqual(await load.boundingBox(), before);
  await trigger.click();
  await page.keyboard.press('Escape');
  assert.ok(await page.locator(themeMenu).isHidden());
  await paint();
  assert.ok(await page.locator(panel + '[data-indexing]').isVisible());
  await hit();
  await waitHistoryEnd();
  assert.equal(await load.innerText(), locale.load);
  assert.deepEqual(await load.boundingBox(), before);
  await startHistoryLoad();
  await trigger.press('ArrowUp');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await waitHistoryEnd();
  assert.ok(await page.locator(themeMenu).isHidden());
});

test('real layout markers, hidden duplicates, attachment-only turns, text and assistant streaming', async () => {
  const file = name => '<button data-composer-attachment-pill><span class="sr-only">Open</span><span class="block truncate">' + name + '</span><span>PDF</span></button>';
  const hidden = timeline(turn('x','wrong')).replace('role="region"', 'role="presentation"');
  await open(hidden + timeline(turn('b','', file('notes.pdf')) + turn('c','', file('data.pdf')) +
    turn('z','两段<br>提问', file('a.png') + file('b.jpg') + file('c.mov')) + turn('d','两段 提问')));
  await waitRows(6);
  const {file:attachment, image, video} = await panelLocale();
  assert.deepEqual(await labels(), [attachment,attachment,image + ' ×2',video,'两段 提问','两段 提问']);
  const before = await page.locator(row).first().elementHandle();
  await page.locator(region + ' p').first().evaluate(el => { el.firstChild.data = 'Still streaming'; });
  await paint();
  assert.ok(await before.evaluate(el => el.isConnected));
  await page.locator(root + ' .whitespace-pre-wrap').last().evaluate(el => { el.firstChild.data = '新消息'; });
  await paint();
  assert.equal((await labels()).at(-1), '新消息');
});

const loadingImage = '<span role="status" aria-busy="true" aria-label="sample.webp" style="display:block;width:80px;height:80px"></span>';

test('a thumbnail can be indexed before decoding without treating unrelated status icons as uploads', async () => {
  const status = '<span role="status" aria-busy="true" aria-label="Loading"></span>';
  await open(timeline(turn('a','First',status) + turn('b','Caption',loadingImage) +
    turn('c','',loadingImage) + turn('d','Last')));
  await paint();
  const {image} = await panelLocale();
  const expected = ['First',image,'Caption',image,'Last'];
  assert.deepEqual(await labels(), expected);
  const ids = () => page.locator(row).evaluateAll(rows => rows.map(r => r.dataset.id));
  const before = await ids();
  await expandIfNeeded();
  await page.locator(row).nth(2).click();
  await page.locator('[data-turn-key="b"] [role=status]').evaluate(el => {
    el.outerHTML = '<button style="height:80px"><img alt="sample.webp" width="78" height="78"></button>';
  });
  await paint();
  assert.deepEqual(await labels(), expected);
  assert.deepEqual(await ids(), before);
  assert.equal(await page.locator(row + '[aria-current]').getAttribute('data-id'), before[2]);
  await page.locator('[data-turn-key="b"] button').first().evaluate(el => el.remove());
  await waitRows(4);
  assert.equal((await ids())[1], before[2], 'the text must keep its identity as uploads appear or disappear');
});

test('remounting a caption before its image keeps both rows and the selected dot stable', async () => {
  const caption = turn('b','Caption',loadingImage);
  await open(timeline(turn('a','First') + caption + turn('c','Last')));
  await waitRows(4);
  await expandIfNeeded();
  await page.locator(row).nth(2).click();
  await page.waitForFunction(sel => document.querySelector(sel)?.getAttribute('data-id') === 'b/text-0',
    dot+'[aria-current]');
  const lost = await page.evaluate(async ({row,dot,caption,plain}) => {
    const failures = [];
    const probe = new MutationObserver(() => {
      const count = document.querySelectorAll(row).length;
      const selected = document.querySelector(dot+'[aria-current]')?.dataset.id;
      if (count !== 4 || selected !== 'b/text-0') failures.push([count,selected]);
    });
    probe.observe(document.querySelector('#cn-panel'), {subtree:true, childList:true, attributes:true});
    const replace = html => {
      document.querySelector('[data-turn-key=b]').closest('[data-virtualized-turn]').outerHTML = html;
    };
    for (let i = 0; i < 3; i++) {
      replace(plain);
      await new Promise(resolve => setTimeout(resolve, 55));
      replace(caption);
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    probe.disconnect();
    return failures;
  }, {row,dot,caption,plain:turn('b','Caption')});
  assert.deepEqual(lost, []);
  await page.locator('[data-turn-key=b] [role=status]').evaluate(el => el.remove());
  await waitRows(3);
  assert.deepEqual(await labels(), ['First','Caption','Last']);
});

test('a caption that left the virtual window gets a fresh upload wait on the next visit', async () => {
  const full = turn('b','Caption',loadingImage);
  const plain = turn('b','Caption');
  await open(timeline(turn('a','First') + full + turn('c','Last')));
  await waitRows(4);
  const ids = () => page.locator(dot).evaluateAll(dots => dots.map(el => el.dataset.id));
  const initial = await ids();
  const slot = page.locator('[data-virtualized-turn]:has([data-turn-key=b])');
  await slot.evaluate((el,html) => { el.outerHTML = html; }, plain);
  await paint();
  await slot.evaluate(el => el.remove());
  await page.waitForTimeout(260);
  assert.deepEqual(await ids(), initial);
  await page.locator('[data-virtualized-turn]:has([data-turn-key=c])').evaluate((el,html) => {
    el.insertAdjacentHTML('beforebegin', html);
  }, plain);
  await paint();
  assert.deepEqual(await ids(), initial, 'the previous visit must not expire a newly mounted upload');
  await slot.evaluate((el,html) => { el.outerHTML = html; }, full);
  await paint();
  assert.deepEqual(await ids(), initial);
  await page.locator('[data-turn-key=b] [role=status]').evaluate(el => el.remove());
  await waitRows(3);
  assert.deepEqual(await labels(), ['First','Caption','Last']);
});

test('search handles Chinese composition, literal punctuation, highlighting, keyboard jumps and manual scrolling', async () => {
  await open(timeline(turn('a','第一段') + turn('b','看一下这个 [例子]') + turn('c','最后一个问题')));
  await waitRows(3);
  await expandIfNeeded();
  const input = page.locator(panel + ' input');
  await input.evaluate(el => {
    el.value = '临时拼音';
    el.dispatchEvent(new InputEvent('input', {bubbles:true, isComposing:true}));
    el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', isComposing:true}));
  });
  assert.equal(await page.locator(row).count(), 3);
  await input.fill('[例子]');
  assert.equal(await page.locator(row + ' mark').innerText(), '[例子]');
  assert.equal(await page.locator(row + ' .cn-index').innerText(), '2');
  await input.press('Enter');
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop > 400, region);
  await input.press('Escape');
  await waitRows(3);
  await page.locator(region).evaluate(el => { el.scrollTop = 1150; });
  await page.waitForFunction(s => document.querySelector(s + '[aria-current] .cn-index')?.textContent === '3', row);
  await input.blur();
  await page.locator(collapseButton).click();
  await page.locator(dot).first().click();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop === 0, region);
  assert.equal(await page.locator(dot + '[aria-current]').getAttribute('title'), '1 · 第一段');
  await expandIfNeeded();
});

test('switching project conversations drops the old transcript before the delayed replacement', async () => {
  await open(timeline(turn('a','Old chat') + turn('b','Old end')));
  await waitRows(2);
  await expandIfNeeded();
  await page.locator(panel + ' input').fill('end');
  await page.evaluate(() => history.pushState({}, '', '?model=other#part'));
  await paint();
  assert.equal(await page.locator(panel + ' input').inputValue(), 'end');
  await page.evaluate(() => history.pushState({}, '', '/g/g-p-project/c/two'));
  await paint();
  assert.equal(await page.locator(panel).isVisible(), false);
  assert.equal(await page.locator(panel + ' input').inputValue(), '');
  await page.locator('main').evaluate((el, html) => {el.innerHTML = html;}, timeline(turn('x','New chat'), 'two'));
  await waitRows(1);
  assert.deepEqual(await labels(), ['New chat']);
  await page.locator(panel).evaluate(el => el.remove());
  await paint();
  assert.equal(await page.locator(panel).count(), 1);
  await page.evaluate(() => history.replaceState({}, '', '/'));
  await paint();
  assert.equal(await page.locator(panel).isVisible(), false);
});

test('index survives virtual windows, restores an unmounted target, and stops a pending jump on user input', async () => {
  const windowOf = (start, size) => '<div style="height:' + (480 * start) + 'px"></div>' +
    Array.from({length:size}, (_,j) => turn('q' + (start+j),'Prompt ' + (start+j))).join('') +
    '<div style="height:' + (480 * (9 - start - size)) + 'px"></div>';
  await open(timeline(windowOf(6,3)));
  await waitRows(3);
  const setWindow = async (start, size) => {
    await page.locator(root).evaluate((el, html) => { el.innerHTML = html; }, windowOf(start,size));
    await paint();
  };
  await setWindow(4,3);
  await setWindow(0,2);
  await setWindow(1,4);
  await setWindow(6,3);
  await waitRows(9);
  assert.deepEqual(await labels(), Array.from({length:9}, (_,i) => 'Prompt ' + i));
  await expandIfNeeded();
  await page.locator(region).evaluate((el,html) => {
    el.scrollTop = 3200;
    el.addEventListener('scroll', () => {
      if (el.scrollTop < 800) el.querySelector('[data-thread-find-target]').innerHTML = html;
    });
  }, windowOf(0,3));
  await page.locator(row).nth(1).click();
  await page.waitForFunction(sel => document.querySelector(sel + ' [data-turn-key="q1"]')?.getBoundingClientRect().top < 120, root);
  await page.waitForFunction(sel => !document.querySelector(sel).hasAttribute('aria-busy'), panel);
  assert.equal(await page.locator(row).count(), 9);
  await page.locator(row).last().click();
  await page.locator(panel + '[aria-busy=true]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(panel).getAttribute('aria-busy'), null);
  await page.locator(region).evaluate(el => { el.scrollTop = 123; });
  await page.waitForTimeout(350);
  assert.equal(await page.locator(region).evaluate(el => el.scrollTop), 123);
});

test('legacy numbered turns, old upload tiles, deep scroll container and replaced branch', async () => {
  const old = (n,id,text) => `<article data-testid="conversation-turn-${n}" data-turn="user"><h5 class="sr-only">You said</h5>
    <div data-message-author-role="user" data-message-id="${id}">${text}</div></article>`;
  const contents = old(1,'a','<img alt="screenshot.png"><div class="whitespace-pre-wrap">First</div>') +
    old(3,'b','<div class="group/file-tile"><div class="truncate font-semibold">clip.mov</div></div>') +
    old(5,'c','Last message');
  await open('<div class="scroll"><div class="column">' + '<div>'.repeat(26) + contents + '</div>'.repeat(26) +
    '</div></div>', '/share/public', 'en');
  await waitRows(4);
  const {image, video} = await panelLocale();
  assert.deepEqual(await labels(), [image,'First',video,'Last message']);
  await expandIfNeeded();
  await page.locator(row).last().click();
  await page.waitForFunction(() => document.querySelector('.scroll').scrollTop > 750);
  await page.locator('.column').evaluate((el, html) => { el.innerHTML = html; }, old(3,'edited','Edited'));
  await waitRows(3);
  assert.deepEqual(await labels(), [image,'First','Edited']);
});

test('responsive gutter, theme persistence, dot rail and panel layout', async () => {
  const prompts = ['如何整理访谈记录？','按受访者的使用习惯分类','标出需要再次确认的结论，给每一条附上原始访谈出处',
    '这两次访谈有哪些共同点？','分析其中的差异','整理成对照表','把结果缩短到一页','生成下一轮访谈的提纲'];
  await open(timeline(prompts.map((msg,i) => turn('id-'+i,msg)).join('')));
  await waitRows(8);
  await expandIfNeeded();
  const bounds = await page.locator(panel).boundingBox();
  const column = await page.locator(root).boundingBox();
  assert.ok(bounds.x > column.x + column.width);
  assert.ok(bounds.y + bounds.height < 500);
  assert.equal(await page.locator(panel).evaluate(e => getComputedStyle(e).colorScheme), 'dark');
  const screenshot = async name => {
    if (process.env.CONE_DECK_PREVIEWS) await page.screenshot({path:path.join(process.env.CONE_DECK_PREVIEWS,name + '.png'),clip:{x:1184,y:28,width:240,height:516}});
  };
  await screenshot('dark');
  await page.locator(themeTrigger).click();
  await page.locator(themeItem + '[value=light]').click();
  await page.locator(panel + ' input').fill('访谈');
  await screenshot('light');
  await page.locator(panel + ' input').press('Escape');
  await page.locator(panel + ' input').press('Escape');
  await page.reload();
  await page.locator(rail).waitFor();
  assert.equal(await page.locator(panel).evaluate(e => getComputedStyle(e).colorScheme), 'light');
  await expandIfNeeded();
  await page.setViewportSize({width:390,height:736});
  await page.locator(rail).waitFor();
  assert.equal(await page.locator(dot).count(), 8);
  await expandIfNeeded();
  await page.locator(row).nth(3).click();
  assert.ok(await page.locator(rail).isVisible());
  await page.setViewportSize({width:1424,height:608});
  await page.locator(panel + ' .cn-expanded').waitFor();
  await page.locator(themeTrigger).click();
  assert.equal(await page.locator(themeItem + '[aria-checked=true]').getAttribute('value'), 'light');
  await page.locator(themeItem + '[value=system]').click();
});

test('new chat promotion, a reused turn wrapper and multiple content blocks', async () => {
  await open(timeline(turn('first','介绍') + turn('second','原提问') + turn('third','旧分支')), '/');
  await waitRows(3);
  await page.evaluate(() => history.replaceState({}, '', '/c/one'));
  await paint();
  assert.deepEqual(await labels(), ['介绍','原提问','旧分支']);
  await page.locator(root).evaluate(el => {
    const unit = el.querySelector('[data-turn-key="second"] [data-chatgpt-search-unit-key$=":user"]');
    unit.dataset.chatgptSearchMessageIds = 'edited';
    unit.querySelector('[data-user-message-bubble]').innerHTML =
      '<div data-search-result-target>新问题</div><div data-search-result-target>补充</div>';
    el.querySelector('[data-turn-key="third"]').remove();
  });
  await waitRows(2);
  assert.deepEqual(await labels(), ['介绍','新问题 补充']);
});

test('fallback bubbles ignore hidden elements, accessory UI and assistant copies', async () => {
  await open(timeline(`
    <div style="display:none"><div data-user-message-bubble="true">Hidden</div></div>
    <div data-turn-key="old"><div data-user-message-bubble="true"><button>Copy</button><span class="sr-only">User</span>Plain</div></div>
    <div data-content-search-unit-key="next:0:user"><div data-user-message-bubble="true">Second</div></div>
    <div data-content-search-unit-key="next:1:assistant"><div data-user-message-bubble="true">Wrong role</div></div>
  `));
  await waitRows(2);
  assert.deepEqual(await labels(), ['Plain','Second']);
});

test('missing target restores reading position, and switching chats cancels further seeking', async () => {
  await open(timeline(turn('a','Mounted') + turn('b','Gone') + turn('c','Last')));
  await waitRows(3);
  await expandIfNeeded();
  await page.locator(root).evaluate(el => {
    el.querySelector('[data-turn-key="b"]').remove();
    el.closest('[role="region"]').scrollTop = 150;
  });
  await paint();
  await page.locator(row).nth(1).click();
  await page.locator(panel + '[aria-busy=true]').waitFor();
  await page.locator('.cn-status:not(:empty)').waitFor({timeout:9500});
  assert.equal(await page.locator(region).evaluate(el => el.scrollTop), 150);
  await page.locator(row).nth(1).click();
  await page.locator(panel + '[aria-busy=true]').waitFor();
  await page.evaluate(html => {
    history.pushState({}, '', '/c/two');
    document.querySelector('main').innerHTML = html;
  }, timeline(turn('d','Fresh') + turn('e','Next'), 'two'));
  await waitRows(2);
  await page.waitForTimeout(400);
  assert.equal(await page.locator(region).evaluate(el => el.scrollTop), 0);
  assert.equal(await page.locator(panel).getAttribute('aria-busy'), null);
  assert.deepEqual(await labels(), ['Fresh','Next']);
});

test('first render recovers when the chat becomes visible through CSS, without another message mutation', async () => {
  await open('<div id="late" style="display:none">' + timeline(turn('a','First') + turn('b','Second')) + '</div>');
  await paint();
  assert.equal(await page.locator(panel).isVisible(), false);
  await page.locator('#late').evaluate(el => { el.style.display = 'block'; });
  await waitRows(2);
  assert.ok(await page.locator(panel).isVisible());
});

test('prepending history in disjoint windows keeps the final two prompts ordered and reachable', async () => {
  // Reproduce the layout measured in a live thread, with synthetic prompts.
  const segment = (id, top, height) => '<div style="height:' + (top - 80) + 'px"></div>' +
    turn(id,id) + '<div style="height:' + (height - top - 480) + 'px"></div>';
  await open(timeline(segment('last',32655,40054)));
  await waitRows(1);
  const mount = async (id, top, height) => {
    await page.locator(root).evaluate((el, html) => { el.innerHTML = html; }, segment(id, top, height));
    await paint();
  };
  await mount('file',1664,44519);
  await mount('earlier',4524,60850);
  await mount('previous',40647,60850);
  assert.deepEqual(await labels(), ['earlier','file','previous','last']);
  await mount('earlier',4524,60850);
  await page.locator(region).evaluate((el, html) => {
    el.scrollTop = 4400;
    el.addEventListener('scroll', () => {
      if (el.scrollTop > 53000) el.querySelector('[data-thread-find-target]').innerHTML = html;
    });
  }, segment('last',53451,60850));
  await expandIfNeeded();
  await page.locator(row).last().click();
  await page.waitForFunction(sel => Math.abs(document.querySelector(sel)?.getBoundingClientRect().top - 108) < 2,
    '[data-turn-key="last"] [data-search-result-target]', {timeout:1600});
  assert.equal(await page.locator(row + '[aria-current] .cn-text').innerText(), 'last');
});

test('history indexing traverses async virtual windows, restores the bottom and keeps both ends reachable', async () => {
  const expected = Array.from({length:12}, (_,i) => 'Question ' + (i+1));
  const turns = expected.map((text,i) => i === 4 ?
    turn('h4','', '<button data-composer-attachment-pill>notes.pdf</button>') : turn('h'+i,text));

  // Start at the bottom before the extension runs. Six turns are loaded, but only
  // the last three are mounted. Reaching the top twice fetches two older batches.
  await page.addInitScript(({root,turns}) => {
    document.addEventListener('DOMContentLoaded', () => {
      const thread = document.querySelector(root);
      const scroller = thread.closest('[role="region"]');
      scroller.style.overflowAnchor = 'none';
      let first = 6;
      let pending = false;
      const spacer = n => '<div style="height:' + n * 480 + 'px"></div>';
      function mount(top) {
        const offset = Math.max(0, Math.floor(top / 480) - 1);
        const start = Math.min(turns.length - 3, first + offset);
        thread.innerHTML = spacer(start - first) + turns.slice(start, start + 3).join('') +
          spacer(turns.length - start - 3);
      }
      mount(turns.length * 480);
      scroller.scrollTop = scroller.scrollHeight;
      scroller.addEventListener('scroll', () => {
        setTimeout(() => mount(scroller.scrollTop), 28);
        if (scroller.scrollTop > 1 || !first || pending) return;
        pending = true;
        setTimeout(() => {
          const top = scroller.scrollTop + 3 * 480;
          first -= 3;
          mount(top);
          scroller.scrollTop = top;
          pending = false;
        }, 380);
      });
    });
  }, {root,turns});
  await open(timeline(''));
  await waitRows(3);
  assert.deepEqual(await labels(), expected.slice(-3));
  const initialHeight = await page.locator(region).evaluate(el => el.scrollHeight);
  await startHistoryLoad();
  await waitHistoryEnd();
  await page.waitForFunction(sel => {
    const el = document.querySelector(sel);
    return el.scrollHeight - el.clientHeight - el.scrollTop < 2 && el.querySelector('[data-turn-key="h11"]');
  }, region);
  assert.equal(await page.locator(region).evaluate(el => el.scrollHeight), initialHeight + 6 * 480);
  expected[4] = (await panelLocale()).file;
  assert.deepEqual(await labels(), expected);
  const ids = await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id));
  assert.equal(new Set(ids).size, expected.length);
  assert.equal(await page.locator('[contenteditable]').textContent(), 'Draft text');

  await expandIfNeeded();
  for (const index of [0,11]) {
    await page.locator(row).nth(index).click();
    await page.waitForFunction(sel => {
      const top = document.querySelector(sel)?.getBoundingClientRect().top;
      return top >= 0 && top <= 110 && !document.querySelector('#cn-panel[aria-busy=true]');
    }, '[data-turn-key="h' + index + '"] [data-search-result-target]');
    assert.equal(await page.locator(row + '[aria-current] .cn-text').innerText(), expected[index]);
  }
  assert.deepEqual(await labels(), expected);
});

test('history runs only on request, preserves search and returns to the same paragraph after prepending', async () => {
  await open(timeline(Array.from({length:8}, (_,i) => turn('p'+i, 'Prompt '+i)).join('')));
  await waitRows(8);
  await expandIfNeeded();
  const scroller = page.locator(region);
  const position = () => scroller.evaluate(el => el.scrollTop);
  const input = page.locator(panel + ' input');
  await scroller.evaluate(el => {
    el.style.overflowAnchor = 'none';
    el.scrollTop = 1572;
  });
  await input.fill('earlier');
  await page.locator(panel + ' .cn-load').hover();
  await page.waitForTimeout(350);
  assert.equal(await position(), 1572);
  assert.equal(await page.locator(panel + '[data-indexing]').count(), 0);
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop === 0, region);
  await page.locator(root).evaluate((el, html) => el.insertAdjacentHTML('afterbegin',html), turn('prior','Earlier'));
  await waitHistoryEnd();
  assert.equal(await position(), 1572+480);
  assert.equal(await input.inputValue(), 'earlier');
  assert.deepEqual(await labels(), ['Earlier']);
  for (const action of ['escape', 'stop']) {
    await startHistoryLoad();
    await page.waitForFunction(sel => document.querySelector(sel).scrollTop === 0, region);
    if (action === 'escape') await page.keyboard.press('Escape');
    else await page.locator(panel + ' .cn-load').click();
    await waitHistoryEnd();
    assert.equal(await position(), 1572+480);
    assert.equal(await input.inputValue(), 'earlier');
  }
});

test('manual scrolling or switching chats cancels a history pass without late scroll writes', async () => {
  await open(timeline(Array.from({length:9}, (_,i) => turn('p'+i,'Prompt '+i)).join('')));
  await waitRows(9);
  const scroller = page.locator(region);
  await scroller.evaluate(el => { el.scrollTop = 2000; });
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop === 0, region);
  await page.mouse.move(650,250);
  await page.mouse.wheel(0,300);
  await waitHistoryEnd();
  await page.waitForTimeout(400);
  assert.equal(await scroller.evaluate(el => el.scrollTop), 300);
  await startHistoryLoad();
  await page.locator('main').evaluate((el, html) => {
    history.pushState({}, '', '/c/two');
    el.innerHTML = html;
    el.querySelector('[role=region]').scrollTop = 172;
  }, timeline(turn('other','Other chat') + turn('second','Next'), 'two'));
  await waitHistoryEnd();
  await waitRows(2);
  await page.waitForTimeout(400);
  assert.equal(await scroller.evaluate(el => el.scrollTop), 172);
  assert.deepEqual(await labels(), ['Other chat', 'Next']);
});

// ChatGPT's history spinner is a sibling of the virtualized list. It stays
// mounted while older batches are available, even when the reader is at the end.
const earlierMarker = '<div class="py-4"><div role="status"><div class="motion-safe:animate-spin"></div>Earlier messages…</div></div>';

test('the reading viewport stays still across scrolls and prepends, then releases at the bookmark', async () => {
  await page.setViewportSize({width:1696, height:608});
  await open(timeline(earlierMarker + Array.from({length:8}, (_,i) => turn('q'+i,'Question '+i)).join('')));
  await waitRows(8);
  await expandIfNeeded();
  // Reused host animation names would prevent a single viewport capture.
  await page.addStyleTag({content:'[data-search-result-target] {view-transition-name: prompt;}'});
  const scroller = page.locator(region);
  await scroller.evaluate(el => {
    el.style.overflowAnchor = 'none';
    el.scrollTop = 2022;
  });
  await paint();
  const before = await readingArea();
  const native = await scroller.evaluate(el => typeof el.startViewTransition === 'function' &&
    typeof ViewTransition.prototype.waitUntil === 'function');
  const still = async () => {
    if (native) assert.ok(before === await readingArea(), 'the visible paragraph changed while indexing');
    else assert.equal(await page.locator(root).evaluate(el => getComputedStyle(el).opacity), '0');
  };
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop <= 1, region);
  await still();
  await page.locator(root).evaluate((el, html) => {
    el.firstElementChild.insertAdjacentHTML('afterend', html);
    el.closest('[role=region]').scrollTop = 480;
  }, turn('prior','Earlier'));
  await page.waitForFunction(sel => document.querySelector(sel).textContent.includes('9'), panel+' .cn-status');
  await still();
  await page.locator(root).evaluate(el => el.firstElementChild.remove());
  await waitHistoryEnd();
  await paint();
  assert.ok(before === await readingArea(), 'reading position changed after loading');
  assert.equal(await scroller.evaluate(el => !!el.activeViewTransition), false);
  await waitRows(9);
  await page.locator(row).first().click();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop === 0, region);
  assert.ok(before !== await readingArea(), 'the view remained frozen after a jump');
});

test('a document scroller hides only the transcript and still triggers lazy loads without motion', async () => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const content = earlierMarker + turn('a','Early') + turn('b','Middle') + turn('c','End');
  await open('<section class="column" data-thread-find-target="conversation">'+content+'</section>'+
    '<div contenteditable="true" style="position:fixed;bottom:0">Draft text</div>');
  await waitRows(3);
  await page.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); });
  await paint();
  const start = await page.evaluate(() => scrollY);
  assert.ok(start > 0);
  await page.evaluate(() => {
    const marker = document.querySelector('section').firstElementChild;
    new IntersectionObserver(([entry], observer) => {
      if (entry.isIntersecting) {
        marker.dataset.reached = 'yes';
        observer.disconnect();
      }
    }).observe(marker);
  });
  await startHistoryLoad();
  await page.locator('section [data-reached="yes"]').waitFor({state:'attached'});
  assert.deepEqual(await page.evaluate(() => [
    getComputedStyle(document.querySelector('section')).opacity,
    getComputedStyle(document.querySelector('aside')).opacity,
    getComputedStyle(document.querySelector('[contenteditable]')).opacity,
    getComputedStyle(document.querySelector('#cn-panel .cn-status'),'::before').animationName,
    !!document.activeViewTransition
  ]), ['0','1','1','none',false]);
  await page.keyboard.press('Escape');
  await waitHistoryEnd();
  assert.equal(await page.evaluate(() => scrollY), start);
  assert.equal(await page.locator('section').evaluate(el => getComputedStyle(el).opacity), '1');
  assert.equal(await page.locator('[contenteditable]').textContent(), 'Draft text');
});

test('the absolute composer stays in the held frame when its containing block is outside the scroller', async () => {
  await page.setViewportSize({width:1696,height:608});
  const turns = Array.from({length:7}, (_,i) => turn('q'+i, 'Question ' + i)).join('');
  await open('<div data-request-input-activity-root style="position:relative">' +
    timeline(earlierMarker + turns) + '</div>');
  await page.addStyleTag({content:`
    [role=textbox]{position:absolute;bottom:42px;left:26%;width:48%;height:76px;
      color:#fff;background:#2044c0;padding:15px;border:4px solid #c577fa;z-index:20}
  `});
  await waitRows(7);
  await expandIfNeeded();
  const scroller = page.locator(region);
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await paint();
  const native = await scroller.evaluate(el => typeof el.startViewTransition === 'function' &&
    typeof ViewTransition.prototype.waitUntil === 'function');
  const before = await readingArea();
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop <= 1, region);
  if (native) {
    assert.ok(before === await readingArea(), 'including the composer must not change the captured area');
    assert.equal(await page.locator('[data-request-input-activity-root]').getAttribute('data-cn-hold'), 'frame');
  }
  await page.keyboard.press('Escape');
  await waitHistoryEnd();
  await paint();
  assert.ok(before === await readingArea(), 'release must restore the complete viewport');
  assert.equal(await page.locator('[role=textbox]').textContent(), 'Draft text');
});

test('a resize just after clicking load falls back safely and releases on stop', async () => {
  await open(timeline(earlierMarker + turn('a','A') + turn('b','B') + turn('c','C')));
  await waitRows(3);
  await expandIfNeeded();
  const scroller = page.locator(region);
  await scroller.evaluate(el => {
    el.scrollTop = 660;
    document.querySelector('#cn-panel .cn-load').click();
    el.style.height = '512px';
  });
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop === 0, region);
  assert.equal(await page.locator(root).getAttribute('data-cn-hold'), 'transcript');
  await page.locator(panel + ' .cn-load').click();
  await waitHistoryEnd();
  assert.equal(await scroller.evaluate(el => el.scrollTop), 660);
  assert.equal(await scroller.evaluate(el => !!el.activeViewTransition), false);
});

test('losing the held frame mid-scan keeps progress visible and returns to the same paragraph', async () => {
  const group = (start, count) => Array.from({length:count}, (_,i) =>
    turn('q'+(start+i), 'Question '+(start+i))).join('');
  await open(timeline(earlierMarker + group(14,3)));
  await waitRows(3);
  const scroller = page.locator(region);
  const thread = page.locator(root);
  const target = page.locator('[data-turn-key="q15"] [data-search-result-target]');
  const offset = () => target.evaluate(el => el.getBoundingClientRect().top);
  await scroller.evaluate(el => {
    el.style.overflowAnchor = 'none';
    el.scrollTop = 515;
  });
  await paint();
  const before = await offset();
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop === 0, region);
  // Reproduce the two effects independently of screenshot implementation:
  // the pane changes width and Chrome drops its temporary frame.
  await scroller.evaluate(el => {
    el.closest('main').style.marginLeft = '200px';
    el.activeViewTransition?.skipTransition();
  });
  await page.locator(root+'[data-cn-hold="transcript"]').waitFor({state:'attached'});
  assert.ok(await page.locator(panel+' .cn-status').isVisible());
  assert.ok(await page.locator(panel+' .cn-load').isEnabled());
  await thread.evaluate((el, earlier) => {
    el.closest('main').style.marginLeft = '';
    el.firstElementChild.outerHTML = earlier;
  }, group(1,13));
  await waitHistoryEnd();
  await waitRows(16);
  assert.deepEqual(await labels(), Array.from({length:16}, (_,i) => 'Question '+(i+1)));
  assert.equal(await offset(), before);
  assert.equal(await thread.evaluate(el => getComputedStyle(el).opacity), '1');
  assert.equal(await page.locator('[contenteditable]').textContent(), 'Draft text');
});

test('a real intersection observer can load earlier turns underneath the steady frame', async () => {
  await open(timeline(earlierMarker + turn('b','B') + turn('c','C') + turn('d','D')));
  await waitRows(3);
  await page.locator(region).evaluate(el => { el.scrollTop = el.scrollHeight; });
  await paint();
  await page.locator(root).evaluate((thread, first) => {
    const el = thread.closest('[role=region]');
    const marker = thread.firstElementChild;
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      el.dataset.reached = el.dataset.cnHold || thread.dataset.cnHold;
      marker.outerHTML = first;
    }, {root:el}).observe(marker);
  }, turn('a','A'));
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.match(await page.locator(region).getAttribute('data-reached'), /^(frame|transcript)$/);
  assert.deepEqual(await labels(), ['A','B','C','D']);
  assert.ok(await page.locator(region).evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop < 2));
});

test('horizontal trackpad motion cannot stop a waiting load, vertical input still takes over', async () => {
  await open(timeline(earlierMarker+turn('a','A')+turn('b','B')+turn('c','C')));
  await waitRows(3);
  await page.locator(region).evaluate(el => { el.scrollTop = el.scrollHeight; });
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop <= 1, region);
  await page.mouse.move(650,250);
  await page.mouse.wheel(120,0);
  await paint();
  assert.equal(await page.locator(panel + '[data-indexing]').count(), 1);
  await page.mouse.wheel(0,260);
  await waitHistoryEnd();
  await page.waitForTimeout(380);
  assert.equal(await page.locator(region).evaluate(el => el.scrollTop), 260);
});

test('history survives a temporary transcript removal and a new scroller for the same conversation', async () => {
  const last = turn('d','D') + turn('e','E') + turn('f','F');
  const first = turn('a','A') + turn('b','B') + turn('c','C');
  await open(timeline(last));
  await waitRows(3);
  await page.locator(region).evaluate(el => { el.scrollTop = el.scrollHeight; });
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop === 0, region);
  await page.locator('main').evaluate((main, html) => {
    main.replaceChildren();
    setTimeout(() => {
      main.innerHTML = html;
      const reg = main.querySelector('[role=region]');
      reg.scrollTop = 1440;
      reg.addEventListener('scroll', () => {
        if (reg.scrollTop < 1) reg.dataset.visitedStart = 'yes';
      });
    }, 240);
  }, timeline(first+last) + '<aside>'+timeline(turn('stray','Side chat'), 'two')+'</aside>');
  await waitHistoryEnd();
  await page.locator('main > [role=region]').waitFor();
  assert.deepEqual(await labels(), ['A','B','C','D','E','F']);
  const reg = page.locator('main > [role=region]');
  assert.equal(await reg.getAttribute('data-visited-start'), 'yes');
  assert.ok(await reg.evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop <= 1));
  assert.match(await page.locator(panel + ' .cn-status').innerText(), /6/);
});

test('one click keeps waiting at the leading spinner across a slow batch and a missed top intersection', async () => {
  const group = (start,n) => Array.from({length:n},(_,i) => turn('k'+(start+i),'Q'+(start+i))).join('');
  await open(timeline(earlierMarker + group(14,3)));
  await waitRows(3);
  await page.locator(root).evaluate((thread, batches) => {
    const el = thread.closest('[role=region]');
    el.style.overflowAnchor = 'none';
    el.scrollTop = el.scrollHeight;
    let requested = 0;
    let loading = false;
    el.addEventListener('scroll', () => {
      if (el.scrollTop > 1 || loading || !batches.length) return;
      requested++;
      // The second visit is missed by the host. It requires leaving and
      // re-entering the trigger area before it fetches another batch.
      if (requested === 2) return;
      loading = true;
      setTimeout(() => {
        const before = el.scrollHeight;
        thread.firstElementChild.insertAdjacentHTML('afterend',batches.shift());
        if (!batches.length) thread.firstElementChild.remove();
        el.scrollTop += el.scrollHeight - before;
        loading = false;
      }, requested === 1 ? 2500 : 350);
    });
  }, [group(12,2),group(1,11)]);
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.deepEqual(await labels(), Array.from({length:16},(_,i) => 'Q'+(i+1)));
  assert.match(await page.locator(panel + ' .cn-status').innerText(), /16/);
  assert.ok(await page.locator(region).evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop < 2));
});

test('a loading indicator inside a prompt or another pane does not hold the page at the top', async () => {
  await open(timeline(turn('a','First',earlierMarker) + turn('b','Last')) +
    '<aside>'+timeline(earlierMarker + turn('stray','Other chat'),'two')+'</aside>');
  await waitRows(2);
  await startHistoryLoad();
  await page.locator(panel + '[data-indexing]').waitFor({state:'detached',timeout:5000});
  assert.deepEqual(await labels(), ['First','Last']);
  assert.match(await page.locator(panel + ' .cn-status').innerText(), /2/);
});

test('a spinner appearing only on the return pass sends the scan back for the missed batch', async () => {
  await open(timeline(turn('b','B')+turn('c','C')+turn('d','D')));
  await waitRows(3);
  await page.locator(root).evaluate((thread,{marker,first}) => {
    const el = thread.closest('[role=region]');
    el.style.overflowAnchor = 'none';
    el.scrollTop = el.scrollHeight;
    let topSeen = false;
    let signalled = false;
    el.addEventListener('scroll', () => {
      if (el.scrollTop <= 1) {
        topSeen = true;
        if (signalled && thread.firstElementChild.querySelector('[role=status]')) {
          thread.firstElementChild.outerHTML = first;
        }
      } else if (topSeen && !signalled) {
        signalled = true;
        thread.insertAdjacentHTML('afterbegin',marker);
      }
    });
  }, {marker:earlierMarker,first:turn('a','A')});
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.deepEqual(await labels(), ['A','B','C','D']);
  assert.ok(await page.locator(region).evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop < 2));
});

test('a permanently stalled history loader retries twice, reports a partial result and restores the bottom', async () => {
  await open(timeline(earlierMarker + turn('a','A') + turn('b','B') + turn('c','C')));
  await waitRows(3);
  await page.locator(region).evaluate(el => {
    el.scrollTop = el.scrollHeight;
    el.dataset.starts = '0';
    el.addEventListener('scroll', () => {
      if (el.scrollTop <= 1) el.dataset.starts = String(Number(el.dataset.starts)+1);
    });
  });
  await startHistoryLoad();
  await page.locator(panel + '[data-indexing]').waitFor({state:'detached',timeout:22000});
  assert.equal(await page.locator(region).getAttribute('data-starts'), '3');
  assert.match(await page.locator(panel + ' .cn-status').innerText(), /missing|请重试|請重試/i);
  assert.ok(await page.locator(region).evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop < 2));
  assert.deepEqual(await labels(), ['A','B','C']);
});

test('a different conversation mounting before a route change never inherits a pending scan', async () => {
  const turns = turn('a','A') + turn('b','B') + turn('c','C');
  await open(timeline(turns));
  await waitRows(3);
  await page.locator(region).evaluate(el => { el.scrollTop = el.scrollHeight; });
  await startHistoryLoad();
  await page.locator('main').evaluate((el, html) => {
    el.innerHTML = html;
    el.querySelector('[role=region]').scrollTop = 320;
  }, timeline(turn('x','Fresh') + turn('y','Other'), 'two'));
  await page.waitForTimeout(250);
  assert.equal(await page.locator(region).evaluate(el => el.scrollTop), 320);
  await page.evaluate(() => history.pushState({}, '', '/c/two'));
  await waitHistoryEnd();
  await waitRows(2);
  await page.waitForTimeout(350);
  assert.deepEqual(await labels(), ['Fresh','Other']);
  assert.equal(await page.locator(region).evaluate(el => el.scrollTop), 320);
});

function longThread() {
  // Replay the live layout using only synthetic messages. The image stays a
  // placeholder until after the virtual window has moved away.
  const heights = [7825,16404,8079,886,912,17114,3432,13459,3128,11829,7711,12792,7266];
  const parts = ['text','file','file','file','image text','text','file text','file text',
    'file','file','text','text','text'].map(kinds => kinds.split(' '));
  const turns = heights.map((height,i) => {
    const media = parts[i].includes('image') ? loadingImage : parts[i].includes('file')
      ? '<button data-composer-attachment-pill>sample.pdf</button>' : '';
    return turn('long'+i,parts[i].includes('text') ? 'Note '+i : '',media)
      .replace('data-virtualized-turn', 'data-virtualized-turn style="height:'+height+'px"');
  });
  return {heights,parts,turns};
}

test('the downward pass fills unmounted gaps and corrects offsets when very long turns expand', async () => {
  const {heights,parts,turns} = longThread();
  await page.addInitScript(({root,turns,heights}) => {
    document.addEventListener('DOMContentLoaded', () => {
      const el = document.querySelector(root);
      const scroll = el.closest('[role=region]');
      scroll.style.overflowAnchor = 'none';
      let reachedStart = false;
      let expanded = false;
      function draw(top) {
        if (top === 0) reachedStart = true;
        let y = 80;
        el.innerHTML = heights.map((height,i) => {
          const deferred = i === 6 || i === 7;
          const estimated = i === 7 && !expanded ? 280 : height;
          const inRange = top === Infinity ? i >= 10 :
            top + scroll.clientHeight >= y && top < y + estimated;
          if (i === 7 && inRange && reachedStart) expanded = true;
          const size = i === 7 && !expanded ? 280 : height;
          y += size + 12;
          const block = inRange && (reachedStart || !deferred) ? turns[i] :
            '<div data-virtualized-turn style="height:'+size+'px"></div>';
          return block + '<div style="height:12px"></div>';
        }).join('');
      }
      draw(Infinity);
      scroll.scrollTop = scroll.scrollHeight;
      scroll.addEventListener('scroll', () => {
        // Keep the initial three-turn window until the reader actually moves.
        if (!reachedStart && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1) return;
        setTimeout(() => draw(scroll.scrollTop), 30);
      });
    });
  }, {root,turns,heights});
  await open(timeline(''));
  await waitRows(3);
  await startHistoryLoad();
  await waitHistoryEnd();
  const locale = await panelLocale();
  const expected = parts.flatMap((kinds,i) => kinds.map(kind => ({
    turn:i, kind, label:kind === 'text' ? 'Note '+i : locale[kind]
  })));
  assert.deepEqual(await labels(), expected.map(e => e.label));
  assert.match(await page.locator(panel + ' .cn-status').innerText(), /16/);
  assert.ok(await page.locator(region).evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop <= 1));
  const targets = {text:'[data-search-result-target]', image:'[role=status]', file:'[data-composer-attachment-pill]'};
  for (const index of [0,15,1,14,2,13,3,12,4,11,5,10,6,9,7,8]) {
    const entry = expected[index];
    const target = '[data-turn-key=long'+entry.turn+'] '+targets[entry.kind];
    const button = page.locator(row).nth(index);
    await button.click();
    await page.waitForFunction(selector => {
      const top = document.querySelector(selector)?.getBoundingClientRect().top;
      return top >= 0 && top <= 110 && !document.querySelector('#cn-panel[aria-busy=true]');
    },target);
    assert.equal(await button.getAttribute('aria-current'), 'true');
    assert.equal(await page.locator(row).count(), 16);
  }
});

// The two history requests are independent of which turns are rendered.
// Older spacers expand on first view. The first turn of the middle batch
// also shrinks by 52px when it is no longer the first message.
async function openBatchedThread(options = {}) {
  const {heights,parts,turns} = longThread();
  if (options.headUpload) {
    turns[0] = turns[0].replace('data-chatgpt-search-message-ids="long0">',
      'data-chatgpt-search-message-ids="long0">' + loadingImage);
    parts[0].unshift('image');
  }
  await page.setViewportSize({width:1696,height:659});
  await page.addInitScript(({root,turns,heights,marker,options}) => {
    const {blank, stall, uploadDelay = 55, firstDelay = 825, displaced} = options;
    let {extra} = options;
    document.addEventListener('DOMContentLoaded', () => {
      const thread = document.querySelector(root);
      const scroll = thread.closest('[role=region]');
      scroll.style.overflowAnchor = 'none';
      thread.style.padding = '90px 0 117px';
      let first = 8;
      let busy = false;
      let reached = 0;
      let started = false;
      document.addEventListener('click', event => {
        if (event.target.closest('.cn-load')) started = true;
      }, true);
      const sizes = heights.slice();
      for (const i of [0,3,4,5,8]) sizes[i] = 280;
      sizes[9] -= 158;
      const listHeight = () => sizes.slice(first).reduce((a,b) => a+b+12, -12);
      function draw(top, initial = false) {
        const blocks = [];
        let y = 0;
        let start;
        let adjustment = 0;
        for (let i = first; i < turns.length; i++) {
          const position = 90 + (first ? 62 : 0) + y;
          if (initial ? i >= 10 : top - 280 < position + sizes[i] && top + scroll.clientHeight + 280 > position) {
            start ??= y;
            const actual = i === 3 && first ? heights[i] + 52 : heights[i];
            if (position <= top + 280) adjustment += actual - sizes[i];
            sizes[i] = actual;
            // A spacer the size of a complete reply is still unverified.
            if ((blank === true && i === 6 && !reached) || (blank === 'initial' && initial && i === 11)) {
              blocks.push('<div data-virtualized-turn style="height:'+actual+'px"></div>');
              scroll.dataset.blank = 'yes';
            } else {
              blocks.push(turns[i].replace('height:'+heights[i]+'px','height:'+actual+'px'));
            }
          }
          y += sizes[i] + 12;
        }
        const below = !initial && top + scroll.clientHeight + 280 < y + 90 ? 'data-virtualized-turns-below="true"' : '';
        thread.innerHTML = (first ? marker : '') + '<span hidden></span><div style="display:contents">' +
          '<div ' + below + ' style="height:' + (y-12) + 'px;display:flow-root">' +
          '<div style="display:flex;flex-direction:column;gap:12px;margin-top:' + (start || 0) + 'px">' +
          blocks.join('') + '</div></div></div>';
        if (scroll.dataset.repeatUpload) {
          thread.querySelector('[data-turn-key=long5] [data-chatgpt-search-message-ids]')
            ?.insertAdjacentHTML('afterbegin', scroll.dataset.repeatUpload);
        }
        for (const media of thread.querySelectorAll('[data-turn-key=long0] [role=status], [data-turn-key=long4] [role=status], [data-turn-key=long7] [data-composer-attachment-pill]')) {
          const parent = media.parentElement;
          media.remove();
          setTimeout(() => parent.prepend(media), uploadDelay);
        }
        // This upload mounts first. Its caption appears on the overlap.
        const caption = thread.querySelector('[data-turn-key=long6] [data-user-message-bubble]');
        if (caption) {
          const parent = caption.parentElement;
          caption.remove();
          setTimeout(() => parent.prepend(caption), 60);
        }
        scroll.scrollTop = top + adjustment;
      }
      draw(0,true);
      scroll.scrollTop = scroll.scrollHeight;
      scroll.addEventListener('scroll', () => {
        // The host can signal one more batch only when we restore the reader.
        if (extra && !first && reached && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1) {
          turns.unshift(extra);
          sizes.unshift(720);
          heights.unshift(720);
          first = 1;
          extra = '';
        }
        const atBottom = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1;
        if (displaced && first === 3 && busy && scroll.scrollTop > 5000 && !scroll.dataset.displaced) {
          // The page measures a much taller answer without compensating
          // scrollTop. The previous anchor is now several screens below us.
          scroll.dataset.displaced = 'yes';
          turns[7] = turns[7].replace('height:'+heights[7]+'px', 'height:'+(heights[7]+9000)+'px');
          heights[7] += 9000;
          sizes[7] += 9000;
        }
        // The initial three turns are evicted on the first scroll. Returning
        // to the bottom now mounts only the last one, as on the real page.
        if (started && first === 8 && atBottom) scroll.dataset.reread = 'yes';
        draw(scroll.scrollTop, !started && first === 8 && atBottom);
        if (options.slowPaint && started && first === 8 && !scroll.dataset.slowPaint) {
          // Simulate one synchronous render longer than the 500ms seek
          // while real additional prompts and a new list height appear.
          scroll.dataset.slowPaint = 'yes';
          const end = performance.now() + 540;
          while (performance.now() < end) { /* busy main thread */ }
        }
        if (!first) {
          if (scroll.scrollTop <= 1) {
            reached = performance.now();
            if (scroll.dataset.repeatUpload) scroll.dataset.lastPass = '0';
          }
          else if (reached) {
            scroll.dataset.forwardMs ??= String(performance.now() - reached);
            scroll.dataset.lastPass = String(Number(scroll.dataset.lastPass || 0)+1);
          }
        } else if (busy && scroll.scrollTop > 5000) {
          scroll.dataset.overlap = 'yes';
          if (first === 3) scroll.dataset.secondOverlap = 'yes';
        } else if (!busy && scroll.scrollTop <= 1) {
          busy = true;
          if (stall) return;
          setTimeout(() => {
            const height = listHeight()+62;
            first = first === 8 ? 3 : 0;
            if (!first) sizes[3] = heights[3];
            draw(scroll.scrollTop + listHeight() + (first ? 62 : 0) - height);
            busy = false;
          }, first === 8 ? firstDelay : 825);
        }
      });
    });
  }, {root,turns,heights,marker:earlierMarker.replace('<div ', '<div style="height:62px" '),options});
  const pane = '<div data-request-input-activity-root style="position:relative;height:100vh">';
  await open(options.pane ? pane + timeline('') + '</div>' : timeline(''));
  await waitRows(options.blank === 'initial' ? 2 : 3);
  await expandIfNeeded();
  return parts.flatMap((list,i) => list.map(kind => 'long'+i+'/'+kind+'-0'));
}

test('history requests overlap verified turns despite changing heights and late uploads', async () => {
  const ids = await openBatchedThread();
  // A real text baseline and a solid rule make even a 1px shift visible.
  // Gradients can dither differently after the page gains height.
  await page.addStyleTag({content:`
    [data-virtualized-turn]{position:relative}
    [data-turn-key=long12]::after{content:"End of the answer";position:absolute;bottom:68px;
      width:100%;padding-top:15px;border-top:2px solid #3f5369}
  `});
  await paint();
  const before = await readingArea();
  const scroller = page.locator(region);
  const position = () => page.locator('[data-turn-key=long12]').evaluate(el => el.getBoundingClientRect().top);
  const initialPosition = await position();
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).dataset.forwardMs, region);
  const delay = Number(await scroller.getAttribute('data-forward-ms'));
  assert.ok(delay < 1400, 'unnecessary wait at the confirmed head: ' + delay);
  if (await scroller.getAttribute('data-cn-hold') === 'frame') {
    assert.ok(before === await readingArea(), 'the reading view moved while checking late uploads');
  }
  await waitHistoryEnd();
  await paint();
  assert.equal(await position(), initialPosition);
  assert.ok(before === await readingArea(), 'the original bottom was not restored');
  assert.equal(await scroller.getAttribute('data-overlap'), 'yes');
  assert.equal(await scroller.getAttribute('data-reread'), null, 'revisited the already verified end');
  assert.ok(Number(await scroller.getAttribute('data-last-pass')) <= 2, 'rescanned fully verified history');
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  assert.match(await page.locator(panel + ' .cn-status').innerText(), /16/);
  const loadMs = Number(await page.locator(panel).getAttribute('data-load-ms'));
  assert.ok(loadMs >= 825 * 2, 'the duration must include both batches and the return');
});

test('a held pane covers both history batches without moving the composer or changing the scroll area', async () => {
  const ids = await openBatchedThread({pane:true,uploadDelay:145});
  await page.addStyleTag({content:`
    [role=textbox]{position:absolute;bottom:60px;left:30%;width:38%;height:56px;background:#5a29cf;z-index:20}
  `});
  const scroller = page.locator(region);
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await paint();
  const size = await scroller.boundingBox();
  const before = await readingArea();
  const native = await scroller.evaluate(el => typeof el.startViewTransition === 'function' &&
    typeof ViewTransition.prototype.waitUntil === 'function');
  await startHistoryLoad();
  if (native) {
    assert.ok(before === await readingArea(), 'the first frame after clicking load must not flash');
    await page.waitForFunction(sel => document.querySelector(sel).dataset.secondOverlap, region);
    assert.deepEqual(await scroller.boundingBox(), size);
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), 659);
    assert.ok(before === await readingArea());
  }
  await waitHistoryEnd();
  await paint();
  assert.deepEqual(await scroller.boundingBox(), size);
  assert.ok(before === await readingArea());
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
});

test('stopping or taking over a held conversation pane releases the complete view', async () => {
  await openBatchedThread({pane:true,stall:true});
  const scroller = page.locator(region);
  for (const escape of [true,false]) {
    await startHistoryLoad();
    await page.waitForFunction(sel => document.querySelector(sel).scrollTop <= 1, region);
    if (escape) await page.keyboard.press('Escape');
    else {
      await page.mouse.move(850,280);
      await page.mouse.wheel(0,210);
    }
    await waitHistoryEnd();
    assert.equal(await scroller.evaluate(el => el.clientHeight), 659);
    if (escape) assert.ok(await scroller.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1));
  }
});

test('loading the same chat twice rechecks every window and can discover an additional upload', async () => {
  const ids = await openBatchedThread({pane:true});
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  const scroller = page.locator(region);
  await scroller.evaluate((el,html) => {
    el.dataset.lastPass = '0';
    el.dataset.repeatUpload = html;
  }, loadingImage);
  ids.splice(ids.indexOf('long5/text-0'), 0, 'long5/image-0');
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  assert.ok(Number(await scroller.getAttribute('data-last-pass')) <= 2, 'repeated a full return pass');
  assert.ok(await scroller.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1));
  assert.match(await page.locator(panel + ' .cn-status').innerText(), /17/);
});

test('a newly remounted initial caption must get time for its image before leaving the bottom', async () => {
  const ids = await openBatchedThread();
  await page.evaluate(image => {
    document.addEventListener('click', event => {
      if (!event.target.closest('.cn-load')) return;
      const user = document.querySelector('[data-turn-key=long11] [data-chatgpt-search-unit-key$=":user"]');
      const replacement = user.cloneNode(true);
      user.replaceWith(replacement);
      setTimeout(() => replacement.insertAdjacentHTML('afterbegin', image), 140);
    }, {capture:true, once:true});
  }, loadingImage);
  await startHistoryLoad();
  await waitHistoryEnd();
  ids.splice(ids.indexOf('long11/text-0'), 0, 'long11/image-0');
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  assert.equal(await page.locator(region).getAttribute('data-reread'), null);
});

test('a gap inside the initial three turns prevents reusing that range', async () => {
  const ids = await openBatchedThread({blank:'initial'});
  await startHistoryLoad();
  await waitHistoryEnd();
  const scroller = page.locator(region);
  assert.equal(await scroller.getAttribute('data-blank'), 'yes');
  assert.ok(Number(await scroller.getAttribute('data-last-pass')) > 2);
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  assert.ok(await scroller.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1));
});

test('a large height correction seeks the same overlap without restarting the full scan', async () => {
  const ids = await openBatchedThread({displaced:true});
  await startHistoryLoad();
  await waitHistoryEnd();
  const scroller = page.locator(region);
  assert.equal(await scroller.getAttribute('data-displaced'), 'yes');
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  assert.ok(Number(await scroller.getAttribute('data-last-pass')) <= 2);
  assert.ok(await scroller.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1));
});

test('a batch arriving mid-scan does not postpone the next request until the whole batch is checked', async () => {
  const ids = await openBatchedThread({firstDelay:150});
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.equal(await page.locator(region).getAttribute('data-second-overlap'), 'yes');
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
});

test('a long render with actual progress does not expire the seek for the first prompt', async () => {
  const ids = await openBatchedThread({slowPaint:true});
  await startHistoryLoad();
  await waitHistoryEnd();
  const scroller = page.locator(region);
  assert.equal(await scroller.getAttribute('data-slow-paint'), 'yes');
  assert.equal(await scroller.getAttribute('data-second-overlap'), 'yes');
  assert.ok(Number(await scroller.getAttribute('data-last-pass')) <= 2);
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
});

test('a slow response keeps the verified end without a duplicate return pass', async () => {
  const ids = await openBatchedThread({firstDelay:2550});
  await startHistoryLoad();
  await waitHistoryEnd();
  const scroller = page.locator(region);
  assert.equal(await scroller.getAttribute('data-second-overlap'), 'yes');
  assert.ok(Number(await scroller.getAttribute('data-last-pass')) <= 2);
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  assert.ok(await scroller.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1));
});

test('an image and a file appearing after 140ms are both indexed and reachable on the first click', async () => {
  const ids = await openBatchedThread({uploadDelay:140});
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  for (const [id, target] of [['long4/image-0','[data-turn-key=long4] [role=status]'],
                              ['long7/file-0','[data-turn-key=long7] [data-composer-attachment-pill]']]) {
    const index = ids.indexOf(id);
    await page.locator(row).nth(index).click();
    await page.waitForFunction(selector => {
      const top = document.querySelector(selector)?.getBoundingClientRect().top;
      return Math.abs(top - 108) <= 1 && !document.querySelector('#cn-panel[aria-busy]');
    }, target);
    assert.equal(await page.locator(dot).nth(index).getAttribute('aria-current'), 'true');
    assert.equal(await page.locator(row).count(), ids.length);
  }
});

test('the first prompt gets its full upload wait after the final scroll to the top', async () => {
  const ids = await openBatchedThread({headUpload:true, uploadDelay:155});
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.equal(ids[0], 'long0/image-0');
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  assert.ok(await page.locator(region).evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1));
  await page.locator(row).first().click();
  await page.locator(panel + '[aria-busy]').waitFor({state:'detached'});
  // The first item has only 90px of padding above it. The requested 108px
  // anchor is clamped at the actual top of the scroll area.
  assert.equal(await page.locator(region).evaluate(el => el.scrollTop), 0);
  assert.equal(await page.locator('[data-turn-key=long0] [role=status]').evaluate(el => el.getBoundingClientRect().top), 90);
  assert.equal(await page.locator(dot + '[aria-current]').getAttribute('data-id'), ids[0]);
});

test('a blank virtual turn requires another pass even if every spacer has the expected height', async () => {
  const ids = await openBatchedThread({blank:true});
  await startHistoryLoad();
  await waitHistoryEnd();
  const scroller = page.locator(region);
  assert.equal(await scroller.getAttribute('data-blank'), 'yes');
  assert.ok(Number(await scroller.getAttribute('data-last-pass')) > 2);
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ids);
  assert.ok(await scroller.evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop <= 1));
});

test('a new loader during fast restoration triggers another pass for an older prompt', async () => {
  const extra = turn('older','Earlier prompt')
    .replace('data-virtualized-turn','data-virtualized-turn style="height:720px"');
  const ids = await openBatchedThread({extra});
  await startHistoryLoad();
  await waitHistoryEnd();
  const scroller = page.locator(region);
  assert.equal(await scroller.getAttribute('data-overlap'), 'yes');
  assert.deepEqual(await page.locator(row).evaluateAll(els => els.map(el => el.dataset.id)), ['older/text-0', ...ids]);
  assert.ok(await scroller.evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop <= 1));
});

test('Escape during an overlapping history request returns to the original bottom and stops scrolling', async () => {
  await openBatchedThread({stall:true});
  await startHistoryLoad();
  await page.waitForFunction(sel => document.querySelector(sel).dataset.overlap, region);
  await page.keyboard.press('Escape');
  await waitHistoryEnd();
  await page.waitForTimeout(300);
  assert.ok(await page.locator(region).evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop <= 1));
  assert.match(await page.locator(panel + ' .cn-status').innerText(), /Stopped|已停止/);
});

test('a virtual spacer before the first prompt keeps the longer wait for delayed history', async () => {
  const list = '<div data-virtualized-turns-below="true">' + turn('c','C') + turn('d','D') + '</div>';
  await open(timeline(earlierMarker + list));
  await waitRows(2);
  await page.locator(root).evaluate((thread,{a,b}) => {
    const el = thread.closest('[role=region]');
    el.style.overflowAnchor = 'none';
    el.scrollTop = el.scrollHeight;
    el.addEventListener('scroll', () => {
      if (el.scrollTop > 1 || thread.children.length === 1) return;
      thread.firstElementChild.remove();
      thread.firstElementChild.insertAdjacentHTML('afterbegin','<div data-virtualized-turn style="height:480px"></div>' + b);
      setTimeout(() => {
        if (el.scrollTop <= 1) thread.firstElementChild.firstElementChild.outerHTML = a;
      }, 850);
    });
  }, {a:turn('a','A'),b:turn('b','B')});
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.deepEqual(await labels(), ['A','B','C','D']);
});

test('a late history indicator after a confirmed head still brings in a seventeenth prompt', async () => {
  const group = (first,n) => Array.from({length:n},(_,i) => turn('t'+(first+i),'Q'+(first+i))).join('');
  await open(timeline(earlierMarker+'<div data-virtualized-turns-below="true">'+group(15,3)+'</div>'));
  await waitRows(3);
  await page.locator(root).evaluate((thread,{marker,batches}) => {
    const el = thread.closest('[role=region]');
    el.style.overflowAnchor = 'none';
    el.scrollTop = el.scrollHeight;
    const list = thread.lastElementChild;
    el.addEventListener('scroll', () => {
      if (el.scrollTop <= 1 && thread.firstElementChild !== list) {
        thread.firstElementChild.remove();
        list.insertAdjacentHTML('afterbegin',batches.shift());
      } else if (el.scrollTop > 1 && batches.length === 1 && thread.firstElementChild === list) {
        thread.insertAdjacentHTML('afterbegin',marker);
      }
    });
  }, {marker:earlierMarker,batches:[group(2,13),group(1,1)]});
  await startHistoryLoad();
  await waitHistoryEnd();
  assert.deepEqual(await labels(), Array.from({length:17}, (_,i) => 'Q'+(i+1)));
  assert.ok(await page.locator(region).evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop <= 1));
});

import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {build} from 'vite';

const entry = resolve('scripts/annual-layout.jsx');
const {output} = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  resolve: {alias: {
    '@/components/layout/AccountControl': entry, './annualTransport': entry, './memberClient': entry,
    '@': resolve('src'),
  }},
  build: {write: false, rollupOptions: {input: entry}},
});
const browser = await chromium.launch(process.env.CHROME_CHANNEL ? {channel:process.env.CHROME_CHANNEL} : {});
try {
  const page = await browser.newPage({reducedMotion: 'reduce'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(25000);
  const origin = 'http://localhost';
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body:
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>' +
      '<link rel="stylesheet" href="/styles.css"><script type="module" src="/app.js"></script>'});
    if (url.pathname === '/styles.css') return route.fulfill({contentType: 'text/css', body: output.find(o => o.fileName.endsWith('.css')).source});
    if (url.pathname === '/app.js') return route.fulfill({contentType: 'text/javascript', body: output.find(o => o.isEntry).code});
    return route.abort();
  });

  const form = page.locator('form:has(#annual-data-use)');
  const panel = page.getByRole('tabpanel');
  const tabs = page.getByRole('tab');
  function fullyVisible(el) {
    const bounds = el.getBoundingClientRect(), strip = el.parentElement.getBoundingClientRect();
    return bounds.left >= strip.left - 1 && bounds.right <= strip.right + 1;
  }

  async function open(query) {
    await page.goto(origin + '/?' + query);
    if (query === 'signup') {
      await page.getByRole('button', {name: '＋ 新增家人'}).click();
      await page.getByRole('button', {name: /範例孩子.*帶入/}).click();
      assert.ok(await form.locator('nav [aria-current=step]').evaluate(fullyVisible), 'Added person should be in view');
    } else if (query === 'signup&single') {
      await form.locator('[data-annual-person="0"]').waitFor();
    } else {
      await panel.locator('[id^="person-"].reg-card').first().waitFor();
    }
    if (query.startsWith('signup')) {
      assert.equal(await page.locator('[role=tablist],[role=tabpanel]').count(), 0, 'signup is a single form');
    } else {
      assert.ok(await tabs.count() > 0, 'management requires tabs');
    }
    await page.evaluate(() => document.fonts.ready);
  }

  async function sameRow(left, right, label, buttons = false) {
    // Read both rectangles in the same frame, even if opening the editor scrolled the page.
    await Promise.all([left.waitFor(), right.waitFor()]);
    const [a, b] = await left.or(right).evaluateAll(items => items.map(el => el.getBoundingClientRect()));
    assert.ok(a && b && a.width && b.width, label + ': both elements must be visible');
    assert.ok(a.x + a.width <= b.x + 1, label + ': expected separate columns');
    assert.ok(Math.abs(a.y - b.y) <= 1, label + ': top edges differ by ' + Math.abs(a.y - b.y) + 'px');
    if (buttons) assert.ok(Math.abs(a.height - b.height) <= 1 && Math.min(a.height, b.height) >= 44,
      label + ': button heights ' + a.height + '/' + b.height);
  }

  async function checkSize(width, scale, label) {
    await page.setViewportSize({width, height: 800});
    await page.evaluate(scale => {
      document.documentElement.style.fontSize = scale + '%';
      window.scrollTo(0, 0);
    }, scale);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, label + ': horizontal overflow ' + overflow + 'px');
    assert.ok(await tabs.evaluateAll(items => items.every(t =>
      t.clientHeight >= 44 && t.offsetWidth <= t.parentElement.clientWidth + 1 && t.scrollWidth <= t.clientWidth + 1)), label + ': clipped or undersized tabs');
    assert.ok(await panel.locator('[data-person-toggle]').evaluateAll(items => items.every(button => {
      const name = document.getElementById(button.getAttribute('aria-labelledby'));
      return button.scrollWidth <= button.clientWidth + 1 && name && name.clientWidth >= 2 * parseFloat(getComputedStyle(name).fontSize);
    })), label + ' ' + width + 'px ' + scale + '%: compressed member name or overflowing action');
  }

  for (const query of ['saved', 'signup', 'signup&single', 'people=1', 'people=4', 'pending', 'locale=en&pending', 'locale=en', 'locale=ja', 'locale=ko', 'locale=zh-Hans']) {
    await page.setViewportSize({width: 320, height: 800});
    await open(query);
    const signup = query.startsWith('signup');
    const scope = signup ? form : panel;
    const left = scope.locator(signup ? 'nav.reg-card, [data-annual-person]:visible' : '[id^="person-"].reg-card').first();
    const right = scope.locator(signup ? '.reg-card:has(legend:text-is("住宿安排"))' : '#annual-manage .reg-card:visible');
    await right.first().waitFor();
    if (query.includes('pending')) assert.equal(await tabs.locator('[id^=annual-pending-]').count(), 2);
    const widths = signup || query === 'saved' ? [320, 390, 768, 1023, 1024, 1280, 1440] : [320, 1024];
    for (const width of widths) for (const scale of [100, 200]) {
      const label = query + ' ' + width + 'px ' + scale + '%';
      await checkSize(width, scale, query);
      if (width >= 1024) await sameRow(left, right.first(), label);
      if (signup) {
        const stay = await right.boundingBox();
        const consent = await form.locator('#annual-data-use').boundingBox();
        assert.ok(stay.y + stay.height <= consent.y, label + ': lodging must precede consent');
        if (width < 1024) {
          const person = await form.locator('[data-annual-person]:visible').boundingBox();
          assert.ok(person.y + person.height <= stay.y, label + ': lodging must follow person details');
        }
        await checkClipping(form, label);
      }
      if (query === 'signup' && width === 320 && scale === 200) {
        // Let the active-person ResizeObserver finish after the text size changes.
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(await form.locator('nav [aria-current=step]').evaluate(fullyVisible), label);
      }
    }
  }

  for (const width of [390, 1280]) {
    await page.setViewportSize({width, height: 844});
    await open('signup&single');
    const passport = form.locator('[data-passport-fields]');
    const number = passport.getByRole('textbox', {name:'護照號碼'});
    const border = () => number.evaluate(async input => {
      await Promise.allSettled(input.getAnimations().map(effect => effect.finished));
      return getComputedStyle(input).borderColor;
    });
    const normal = await border();
    assert.equal(await form.locator('[aria-invalid=true]').count(), 0, 'no errors on entry');
    const contact = form.getByRole('textbox', {name:'聯絡人姓名', exact:true});
    await form.getByRole('button', {name:/請先填寫.*緊急聯絡人/}).click();
    assert.ok(await contact.evaluate(el=>el===document.activeElement));
    assert.equal(await contact.getAttribute('aria-invalid'), 'true');
    assert.equal(await passport.locator('[aria-invalid=true]').count(), 0, 'do not mark other fields');
    await form.getByRole('button', {name:/請先填寫.*緊急聯絡人/}).click();
    assert.equal(await contact.getAttribute('aria-invalid'), 'true', 'repeat navigation keeps the target highlighted');
    await contact.fill('合成聯絡人');
    assert.notEqual(await contact.getAttribute('aria-invalid'), 'true');
    await number.fill(' TEST');
    assert.notEqual(await number.getAttribute('aria-invalid'), 'true', 'no error during entry');
    await number.press('Tab');
    const error = passport.getByText('請移除前後空白。');
    await error.waitFor();
    assert.equal(await error.evaluate(el => getComputedStyle(el).color), await border(), 'match error label and border');
    assert.equal(await number.getAttribute('aria-invalid'), 'true');
    assert.notEqual(await border(), normal);
    await checkClipping(form, 'passport error ' + width);
    const date = passport.locator('.hhc-date-picker__group');
    await sameRow(number, date, 'passport number and expiry after error ' + width);
    await number.fill('TEST');
    assert.notEqual(await number.getAttribute('aria-invalid'), 'true');
    assert.equal(await error.count(), 0);
    await number.press('Tab');
    assert.equal(await border(), normal);
    await open('signup&single');
    await contact.fill('合成聯絡人');
    const submit = form.getByRole('button', {name:'確認報名', exact:true});
    // A hint disappearing on phone blur must not move the next choice out from under the pointer.
    await form.getByRole('textbox', {name:'聯絡人電話'}).fill('+886900000012');
    await form.getByText('稍後補件', {exact:true}).click();
    assert.ok(await form.getByRole('radio', {name:'稍後補件'}).isChecked(), 'first click after phone input selects defer');
    await form.getByText('否', {exact:true}).click();
    assert.ok(await submit.isDisabled());
    const consent = form.getByRole('checkbox', {name:/我已閱讀/});
    await consent.check();
    assert.ok(await submit.isEnabled());
    await consent.uncheck();
    assert.ok(await submit.isDisabled());
  }

  await open('signup');
  const contact = form.getByRole('textbox', {name: '聯絡人姓名', exact: true});
  await contact.fill('合成聯絡人');
  await form.getByText('自行找同住人', {exact: true}).click();
  await form.getByText('我有邀請碼', {exact: true}).click();
  const code = form.getByLabel('同房邀請碼');
  await code.fill('TEST');
  await code.press('Enter');
  assert.equal(await code.inputValue(), 'TEST');
  assert.equal(await contact.inputValue(), '合成聯絡人');

  await open('saved');
  await checkSize(1280, 100, 'saved');
  assert.equal(await tabs.count(), 5);
  await sameRow(panel.getByRole('button', {name: /查看住宿/}), panel.getByRole('button', {name: /新增家人/}), 'actions', true);
  await page.getByRole('tab', {name: '住宿'}).click();
  await panel.getByRole('button', {name: '修改 · 測試會員 · 住宿安排'}).click();
  const pair = panel.locator('.reg-action-pair button');
  await sameRow(pair.first(), pair.last(), 'lodging', true);
  await panel.getByText('由辦公室安排', {exact: true}).first().click();
  await checkSize(320, 200, 'lodging');
  const [cancel, submit] = await pair.evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect()));
  assert.ok(cancel.bottom <= submit.top && cancel.width === submit.width && cancel.height === submit.height,
    'Lodging actions should stack evenly with enlarged text');
  await tabs.nth(1).focus();
  for (const [key, name, text] of [
    ['ArrowRight', '交通', /HH 101.*HH 102/s], ['ArrowRight', '行程', /即將推出/], ['End', '費用', /8,400/],
  ]) {
    await page.keyboard.press(key);
    const tab = page.getByRole('tab', {name, selected: true});
    assert.ok(await tab.evaluate(el => el === document.activeElement) && await tab.evaluate(fullyVisible), name);
    assert.equal(await panel.count(), 1);
    assert.equal(await panel.getAttribute('id'), await tab.getAttribute('aria-controls'));
    assert.match(await panel.innerText(), text);
    await checkSize(320, 200, name);
  }
  assert.doesNotMatch(await panel.innerText(), /應退|應補|通知|結算|均攤|代墊/);
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  assert.ok(await panel.getByRole('radio', {name: '由辦公室安排'}).isChecked());
  await open('noStay&blank');
  assert.equal(await tabs.count(), 4);
  assert.equal(await page.getByRole('tab', {name: '住宿'}).count(), 0);
  await tabs.first().press('End');
  assert.equal((await panel.innerText()).trim(), '機票原價');
  assert.equal(await panel.locator('.reg-card:visible').count(), 0, 'empty fare card');
  for (const [scenario, count] of [['payer', 3], ['passenger', 1], ['shared', 1]]) {
    await open('saved&fares=' + scenario + '&people=' + count);
    await page.getByRole('tab', {name:'費用'}).click();
    await panel.getByText('NT$ 8,000').first().waitFor();
    const advance = panel.getByText('本人已代墊');
    assert.equal(await advance.count(), scenario === 'passenger' ? 0 : 1);
    assert.equal(await panel.getByText('NT$ 22,000').count(), scenario === 'passenger' ? 0 : 1);
    assert.equal(await panel.locator('bdi[dir="ltr"]').count(), count);
    assert.equal(await panel.getByText('NT$ 6,000').count(), scenario === 'payer' ? 1 : 0);
    if (scenario === 'passenger') assert.doesNotMatch(await panel.innerText(), /陳志明|林雅婷|陳小安/);
    if (scenario === 'shared') assert.doesNotMatch(await panel.innerText(), /王欣怡|林雅婷|陳小安/);
    assert.doesNotMatch(await panel.innerText(), /應退|應補|通知|結算|均攤|HH 101/);
    for (const [width, scale] of [[320,200], [390,100], [1280,100]]) {
      await checkSize(width, scale, scenario);
      await page.setViewportSize({width, height: 844});
      await page.mouse.move(1, 1);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const values = await panel.locator('[dir="ltr"]').evaluateAll(nodes =>
        nodes.map(node => ({right:node.getBoundingClientRect().right, fits:node.scrollWidth <= node.clientWidth+1})));
      assert.ok(values.every(v => v.fits), scenario + ' clipped amount');
      if (scale === 100) {
        assert.ok(values.every(v => Math.abs(v.right - values[0].right) <= 1), scenario + ' column alignment');
        if (process.env.SCREENSHOT_DIR) await page.screenshot({
          path: resolve(process.env.SCREENSHOT_DIR, scenario + '-' + width + '.png'),
        });
      }
    }
  }
  async function checkClipping(scope, label) {
    const clipped = await scope.locator('button,h2,h3,label,dd,p,[role=button]').evaluateAll(nodes =>
      nodes.filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.tagName));
    assert.deepEqual(clipped, [], label + ' clipped controls or text');
  }

  await open('saved&fares=payer&people=3');
  assert.equal(await tabs.count(), 5);
  for (let i = 0; i < 5; i++) {
    const tab = tabs.nth(i);
    await tab.click();
    const label = await tab.getAttribute('aria-label');
    assert.equal(await tab.getAttribute('aria-selected'), 'true', label);
    assert.equal(await panel.count(), 1, label);
    assert.equal(await tab.getAttribute('aria-controls'), await panel.getAttribute('id'), label);
    assert.equal(await page.locator('[role=tabpanel][hidden]:not([inert])').count(), 0, label);
    for (const [width, scale] of [[320, 200], [390, 100], [1280, 100]]) {
      await checkSize(width, scale, label);
      await checkClipping(panel, label + ' ' + width);
    }
  }
  await page.setViewportSize({width:390, height:844});
  await open('saved&fares=payer&people=3');
  await tabs.nth(1).click();
  const shortcuts = panel.locator('details').filter({hasText:'查看可管理的住宿安排'});
  assert.equal(await shortcuts.evaluate(el => el.open), false, 'collapse duplicate room shortcuts on phones');
  const rooms = panel.locator('[data-section="stay"]');
  assert.equal(await rooms.count(), 3);
  const careNote = panel.getByText('孩子的住宿會隨照顧者一併調整。');
  assert.equal(await careNote.count(), 1);
  await careNote.waitFor();
  assert.equal(await rooms.getByRole('heading', {name:'住宿安排'}).count(), 0);
  await shortcuts.locator('summary').click();
  await shortcuts.getByRole('button', {name:/陳小安/}).click();
  assert.ok(await rooms.last().evaluate(el => el === document.activeElement));
  await shortcuts.locator('summary').click();
  await page.setViewportSize({width:1280,height:844});
  await shortcuts.locator('ul').waitFor();

  await page.setViewportSize({width:390,height:844});
  await open('signup');
  const passport = form.locator('[data-passport-fields]:visible');
  const alias = passport.getByRole('textbox',{name:'護照外文別名（選填）'});
  assert.equal(await alias.count(), 0, 'empty optional alias stays out of the phone form');
  const surname = passport.getByRole('textbox',{name:/護照姓氏/});
  const given = passport.getByRole('textbox',{name:/護照名字/});
  const scan = form.locator('button').filter({hasText:'選擇護照照片'});
  assert.ok((await scan.boundingBox()).y < (await surname.boundingBox()).y);
  const top = await surname.boundingBox(), next = await given.boundingBox();
  assert.ok(Math.abs(top.y-next.y)<=1 && top.x+top.width<=next.x, 'phone name fields aligned');
  await surname.fill('CHEN');
  await given.fill('AN');
  const expiry = {year:'2032',month:'09',day:'25'};
  for (const [unit, digits] of Object.entries(expiry)) {
    await passport.locator(`[data-type="${unit}"]`).click();
    await page.keyboard.type(digits);
  }
  await passport.getByRole('button',{name:/護照外文別名/}).click();
  await alias.waitFor();
  assert.ok(await alias.evaluate(el => el === document.activeElement), 'focus the newly opened alias');
  await alias.fill('ANN');
  await form.getByText('與家人同住', {exact: true}).click();
  await form.getByText('由辦公室安排', {exact: true}).click();
  for (const [width, scale] of [[320,200],[1280,100],[390,100]]) {
    await checkSize(width, scale, 'passport');
    assert.equal(await surname.inputValue(),'CHEN');
    assert.equal(await given.inputValue(),'AN');
    assert.equal(await alias.inputValue(),'ANN');
    for (const [unit, digits] of Object.entries(expiry)) {
      assert.equal(await passport.locator(`[data-type="${unit}"]`).getAttribute('aria-valuenow'), String(Number(digits)));
    }
  }
  assert.deepEqual(errors, []);
  console.log('Annual registration and management layout passed in Chromium ' + browser.version());
} finally {
  await browser.close();
}

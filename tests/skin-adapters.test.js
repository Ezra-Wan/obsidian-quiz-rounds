'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {acquireSkins} = require('../src/skin-registry');
const {renderSkin} = require('../src/skin-renderer');
const {bundle, enableSkins} = require('./skin-fixture');
const motion = require('../skins/motion.cjs');

const ids = Array.from('abcdefghijklmno', letter => 'rounds-skins.' + letter);

function workspace() {
  const storage = new Map(), errors = [];
  const events = new EventEmitter();
  events.trigger = events.emit;
  const app = {
    workspace: events,
    loadLocalStorage: key => storage.get(key),
    saveLocalStorage: (key, value) => storage.set(key, value)
  };
  const enable = () => ({unload: enableSkins(events, {error: (...args) => errors.push(args)})});
  return {app, enable, storage, errors};
}

test('独立皮肤包只有三个离线文件，所有材质都已嵌入且未重复打包', () => {
  const manifest = JSON.parse(bundle.get('manifest.json'));
  assert.equal(manifest.id, 'rounds-skins');
  assert.equal(manifest.isDesktopOnly, false);
  assert.deepEqual([...bundle.keys()], ['main.js', 'manifest.json', 'styles.css']);
  const css = bundle.get('styles.css');
  assert.doesNotMatch(css, /@import|bake:|url\((?!["']?data:image\/)/i);
  const images = Array.from(css.matchAll(/url\("(data:image\/[^"]+)"\)/g), m => m[1]);
  assert.equal(new Set(images).size, images.length);
  assert.equal(images.filter(url => url.startsWith('data:image/png;base64,')).length, 4);
  assert.equal(images.filter(url => url.startsWith('data:image/svg+xml,')).length, 3);
  assert.ok(css.includes(motion));
  const surfaces = css.replace(motion, '');
  assert.match(surfaces, /@media \(prefers-reduced-motion: reduce\)/);
  for (const id of ids) {
    const selector = '[data-rounds-skin="' + id + '"]';
    assert.ok(motion.includes(selector + ' { --rs-down:'), id);
    assert.ok(surfaces.includes(selector), id);
  }
});

test('每套基础色板的正文、辅助文字、状态与按钮文字对比度至少为 4.5', () => {
  const lab = workspace(), port = acquireSkins(lab.app), provider = lab.enable();
  function luminance(hex) {
    const rgb = hex.slice(1).match(/../g).map(pair => {
      const c = parseInt(pair, 16) / 255;
      return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
    });
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  }
  for (const id of ids) {
    port.api.select(id);
    const {variables} = port.current();
    const check = (fg, bg) => {
      const a = luminance(variables['--rr-' + fg]), b = luminance(variables['--rr-' + bg]);
      const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      assert.ok(ratio >= 4.5, [id, fg, bg, ratio].join(' '));
    };
    for (const key of ['text', 'muted', 'quiz', 'recall', 'correct', 'wrong', 'warning']) check(key, 'bg');
    for (const key of ['quiz', 'recall', 'warning']) check('on', key);
  }
  provider.unload();
  port.release();
});

test('A 至 O 在三个原生界面只提供变量，默认外观清理变量并保留用户打卡设置', () => {
  const lab = workspace(), port = acquireSkins(lab.app), provider = lab.enable();
  assert.deepEqual(port.api.list().map(entry => entry.id), ['default', ...ids]);
  assert.equal(port.api.active(), 'default');
  assert.equal(lab.storage.size, 0);
  for (const role of ['learn', 'quiz', 'recall']) {
    const values = new Map([['--xr-first', '#457ddd']]);
    const root = {
      ownerDocument: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; },
      style: {setProperty: (k, v) => values.set(k, v), removeProperty: k => values.delete(k)}
    };
    for (const id of ids) {
      assert.equal(port.api.select(id), true);
      const skin = port.current();
      assert.deepEqual(skin.views, {});
      assert.equal(renderSkin(root, skin, role), false);
      assert.deepEqual(root.attrs, {'data-rounds-view': role, 'data-rounds-skin': id});
      for (const key of ['bg', 'text', 'muted', 'quiz', 'recall', 'correct', 'wrong']) {
        assert.match(values.get('--rr-' + key), /^#[\da-f]{6}$/i);
      }
      for (const name of ['mark1', 'mark2', 'mark3', 'hit', 'stem']) {
        assert.equal(values.has('--rr-' + name), false);
      }
    }
    port.api.reset();
    renderSkin(root, port.current(), role);
    assert.equal(root.attrs['data-rounds-skin'], 'default');
    assert.deepEqual([...values], [['--xr-first', '#457ddd']]);
  }
  provider.unload();
  port.release();
});

for (const early of [false, true]) {
  test(`皮肤${early ? '先' : '后'}启动，单端和双端交接、重载与主动重置`, () => {
    const {app, enable, storage, errors} = workspace();
    let provider = early && enable();
    const first = acquireSkins(app);
    if (!early) provider = enable();
    const second = acquireSkins(app);
    const {api} = first;
    app.workspace.trigger('rounds:skins-ready:v1', api);
    app.workspace.trigger('rounds:skins-ready:v1', {version: 2});
    assert.equal(api.list().length, 16);
    api.select('rounds-skins.n');
    first.release();
    assert.equal(second.current().id, 'rounds-skins.n');
    provider.unload();
    assert.equal(api.active(), 'default');
    assert.equal(api.list().length, 1);
    assert.equal(storage.get('rounds:skin:v1'), 'rounds-skins.n');
    provider = enable();
    assert.equal(api.active(), 'rounds-skins.n');
    second.release();
    const fresh = acquireSkins(app);
    assert.notEqual(fresh.api, api);
    assert.equal(fresh.current().id, 'rounds-skins.n');
    fresh.api.reset();
    provider.unload();
    provider = enable();
    assert.equal(fresh.api.active(), 'default');
    provider.unload();
    fresh.release();
    const alone = acquireSkins(app);
    assert.equal(alone.api.list().length, 1);
    alone.release();
    assert.deepEqual(errors, []);
  });
}

test('注册遇到重名时原样保留已有皮肤，清理本次的部分注册', () => {
  const {app, enable, errors} = workspace(), port = acquireSkins(app);
  const original = port.api.registerSkin({id: ids[7], name: 'Existing'});
  port.api.select(ids[7]);
  const provider = enable();
  assert.equal(errors.length, 1);
  assert.match(errors[0][1].message, /Duplicate/);
  assert.equal(port.current().name, 'Existing');
  assert.deepEqual(port.api.list().map(x => x.id), ['default', ids[7]]);
  original();
  app.workspace.trigger('rounds:skins-ready:v1', port.api);
  assert.equal(port.api.list().length, 16);
  provider.unload();
  assert.equal(port.api.list().length, 1);
  port.release();
});

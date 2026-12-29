'use strict';
const assert = require('node:assert/strict');
const {compileFunction} = require('node:vm');
const {files} = require('../skins/build.cjs');

const bundle = files();
const init = compileFunction(bundle.get('main.js'), ['module', 'require', 'console']);

// The workspace doubles in tests use EventEmitter. Adapt its `on` return
// value to an Obsidian event reference so unloading also exercises cleanup.
function enableSkins(emitter, log = console) {
  const cleanup = [];
  const workspace = {
    on(name, fn) {
      emitter.on(name, fn);
      return {name, fn};
    },
    trigger: emitter.trigger.bind(emitter)
  };
  class Plugin {
    constructor() { this.app = {workspace}; }
    register(cb) { cleanup.push(cb); }
    registerEvent({name, fn}) { this.register(() => emitter.off(name, fn)); }
  }
  const mod = {};
  init(mod, name => {
    assert.equal(name, 'obsidian');
    return {Plugin};
  }, log);
  new mod.exports().onload();
  return () => cleanup.splice(0).reverse().forEach(fn => fn());
}
module.exports = {bundle, enableSkins};

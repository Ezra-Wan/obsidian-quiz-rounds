'use strict';
// The original key-down, return and switch timings in milliseconds.
// Four values denote a cubic Bézier. Two denote damping and angular frequency.
const profiles = {
  a: [[95,.2,0,.38,.9], [380,.56,12], [340,.68,10.5]],
  b: [[65,.22,0,.55,1], [150,.13,.78,.25,1], [175,.2,0,.38,.9]],
  c: [[115,.3,0,.52,1], [290,1,7.6], [275,.4,.14,.3,1]],
  d: [[95,.22,0,.55,1], [220,.3,.6,.3,1], [230,.22,0,.3,1]],
  e: [[70,.2,0,.38,.9], [160,.2,0,.38,.9], [200,.2,0,.38,.9]],
  f: [[85,.2,0,.36,1], [310,.66,10], [250,.3,.15,.3,1]],
  g: [[100,.25,0,.55,1], [280,1,8], [265,.4,.14,.3,1]],
  h: [[80,.2,0,.38,.9], [220,.14,.6,.25,1], [250,.22,.05,.25,1]],
  i: [[60,.22,0,.55,1], [120,.2,0,.38,.9], [160,.2,0,.38,.9]],
  j: [[85,.25,0,.4,1], [190,.2,.65,.3,1], [230,.2,0,.38,.9]],
  k: [[100,.2,0,.38,.9], [350,.61,11], [300,.71,10.5]],
  l: [[80,.2,0,.5,1], [185,.12,.63,.31,1], [200,.2,.1,.38,1]],
  m: [[86,.22,0,.5,1], [265,.71,10], [245,.3,.1,.3,1]],
  n: [[82,.2,0,.5,1], [185,.12,.63,.31,1], [200,.2,.1,.38,1]],
  o: [[72,.24,0,.47,1], [215,1,8.5], [198,.2,0,.38,.9]]
};

// Sample the damped step response once when building. No timers, listeners,
// pointer tracking or frame callbacks in the installed plugin.
function spring(damping, frequency) {
  const w = Math.sqrt(1 - damping ** 2);
  const values = Array.from({length: 61}, (_, i) => {
    if (i === 60) return 1;
    const x = frequency * i / 60;
    const decay = w ? Math.cos(w*x) + damping / w * Math.sin(w*x) : 1 + x;
    return Number((1 - Math.exp(-damping * x) * decay).toFixed(4));
  });
  return 'linear(' + values.join(',') + ')';
}

const actions = ['down', 'up', 'slide'];
const supports = [];
const rules = Object.entries(profiles).map(([key, curves]) => {
  const selector = `[data-rounds-skin="rounds-skins.${key}"]`;
  const timings = curves.map(([ms, ...params], i) => {
    const name = '--rs-' + actions[i];
    if (params.length === 4) return `${name}: ${ms}ms cubic-bezier(${params.join(',')});`;
    supports.push(`${selector} { ${name}: ${ms}ms ${spring(...params)}; }`);
    return `${name}: ${ms}ms ease-out;`;
  });
  return `${selector} { ${timings.join(' ')} }`;
});
module.exports = rules.join('\n') + '\n@supports (transition-timing-function: linear(0,1)) {\n' +
  supports.join('\n') + '\n}\n';

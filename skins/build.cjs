'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {Script} = require('node:vm');
const {zip} = require('../scripts/zip.cjs');
const textures = require('./textures.cjs');
const motion = require('./motion.cjs');

const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n');
const manifest = JSON.parse(read('manifest.json'));

// One continuous path per ink keeps the elbows tangent at every panel width.
function spectrum(start, end, bend) {
  const stripes = ['#ff6554', '#ffa452', '#ffda69', '#7ddbb1', '#63b2df'];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 36" preserveAspectRatio="none">' +
    stripes.map((ink, i) => {
      const y = start + i * 4, z = end + i * 4;
      return '<path fill="none" stroke="' + ink + '" stroke-width="4.3" d="M0 ' + y +
        'H' + bend + ' C' + (bend + 32) + ' ' + y + ' ' + (bend + 32) + ' ' + z +
        ' ' + (bend + 64) + ' ' + z + ' H400"/>';
    }).join('') + '</svg>';
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
}

function files() {
  const main = read('main.js');
  new Script(main, {filename: 'skins/main.js'});
  const assets = {
    sunset: spectrum(17, 3, 184), daylight: spectrum(17, 3, 82), ocean: spectrum(3, 17, 214)
  };
  for (const [name, data] of Object.entries(textures)) assets[name] = 'url("data:image/png;base64,' + data + '")';
  const css = ['surfaces.css', 'materials.css', 'layouts.css', 'retro.css'].map(read).concat(motion).join('\n')
    .replace(/url\("bake:([\w-]+)"\)/g, (_, name) => {
      if (!Object.hasOwn(assets, name)) throw Error('Unknown material: ' + name);
      return assets[name];
    });
  return new Map([['main.js', main], ['manifest.json', read('manifest.json')], ['styles.css', css]]);
}

function build(flags) {
  if (flags.some(flag => flag !== '--check')) throw Error('Use node skins/build.cjs [--check]');
  const check = flags.includes('--check');
  const {id, version} = manifest;
  if (id !== 'rounds-skins' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw Error('Unexpected skin manifest');
  const dir = path.join(__dirname, '..', 'dist');
  const entries = Array.from(files(), ([name, data]) => [id + '/' + name, Buffer.from(data)]);
  const name = id + '-' + version + '.zip';
  if (!check) fs.mkdirSync(path.join(dir, id), {recursive: true});
  for (const [target, bytes] of [...entries, [name, zip(entries)]]) {
    const file = path.join(dir, target);
    if (!check) fs.writeFileSync(file, bytes);
    else if (!fs.readFileSync(file).equals(bytes)) throw Error('Stale skin package: ' + file);
  }
  console.log(check ? 'Verified' : 'Built', path.join(dir, name));
}
if (require.main === module) build(process.argv.slice(2));
module.exports = {files};

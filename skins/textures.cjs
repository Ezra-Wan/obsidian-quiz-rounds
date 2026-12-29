'use strict';
// Bake material tiles and three keycap normals into lighting at build time.
// Keep all pixel work out of the editor, including mobile WebViews.
const textures = {};
const { crc32, deflateSync } = require('node:zlib');

function uint(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(name, data) {
  const body = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([uint(data.length), body, uint(crc32(body))]);
}
function bake(name, w, h, shade, channels = 1) {
  // PNG filter 0, one extra zero byte at the start of each scanline.
  const stride = w * channels + 1;
  const pixels = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sample = shade(x, y);
      const values = channels === 1 ? [sample] : sample;
      values.forEach((v, c) => {
        pixels[y * stride + 1 + x * channels + c] = Math.max(0, Math.min(255, Math.round(v)));
      });
    }
  }
  const format = {1:0, 2:4, 3:2, 4:6}[channels];
  const head = Buffer.concat([uint(w), uint(h), Buffer.from([8, format, 0, 0, 0])]);
  textures[name] = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head),
    chunk('IDAT', deflateSync(pixels, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]).toString('base64');
}

let seed = 457;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296 - 0.5;
}
const noise = () => random() + random() + random();
const { sin, cos, exp, floor, PI } = Math;

// 2/2 twill. Each tow rises above two crossings before diving under two.
// The two orientations catch the softbox differently. The filament streaks
// stay continuous across each crossing and across the borders of the tile.
const pitch = 16, size = pitch * 12;
const filaments = Array.from({ length: size * 2 }, noise);
bake('weave', size, size, (x, y) => {
  const u = (x + 0.5) / pitch, v = (y + 0.5) / pitch;
  const phase = (floor(u) - floor(v) + 12) % 4;
  const warp = phase < 2;
  const cross = 2 * ((warp ? v : u) % 1) - 1;
  const along = (warp ? phase + u % 1 : 3 - phase + v % 1) - 1;
  const edge = (1 - cross ** 6) * (1 - along ** 4);
  const glint = exp(-3.2 * (along + 0.22) ** 2 - 1.3 * (cross + 0.15) ** 2);
  const fiber = filaments[warp ? y : size + x] * 9 + 3 * sin(PI * cross * 7);
  return 13 + edge * (12 + (warp ? 43 : 13) * glint + fiber) + 2 * noise();
});

// Centered on middle gray for soft-light and overlay compositing.
bake('grain', 128, 128, () => 128 + 24 * noise());
const lines = Array.from({ length: 128 }, () => [noise(), random(), random(), random()]);
bake('satin', 256, 128, (x, y) => {
  const [base, a, b, c] = lines[y];
  const t = 2 * PI * x / 256;
  return 128 + 35 * base + 20 * cos(2 * t + a * 2 * PI)
    + 14 * sin(5 * t + b * 2 * PI) + 8 * cos(13 * t + c * 2 * PI) + 9 * noise();
});

// Keycaps at 3x. Height in CSS pixels, x/y on the face of a 40px key.
// The first pass converts the curved bevel and machining into tangent normals.
const side = 120;
const length = Math.hypot;
function depth(k, x, y) {
  const r = [12, 7, 20][k];
  const a = Math.abs(x) - 20 + r, b = Math.abs(y) - 20 + r;
  return r - Math.min(0, Math.max(a, b)) - length(Math.max(a, 0), Math.max(b, 0));
}
function height(k, x, y) {
  const d = Math.max(0, depth(k, x, y));
  const r = length(x, y);
  if (k === 0) return 2.6 * (1 - exp(-d / 2.4)) - 0.0016 * r * r;
  if (k === 1) return 1.1 * Math.min(1, d / 1.65) + 0.4 * (1 - exp(-d / 3));
  return Math.min(1, d / 1.35) + 0.022 * sin(r * 7.8) - 0.00065 * r * r;
}
function normal(k, x, y) {
  const u = height(k, x - 0.125, y) - height(k, x + 0.125, y);
  const v = height(k, x, y - 0.125) - height(k, x, y + 0.125);
  const mag = length(u, v, 0.25);
  return [u / mag, v / mag, 0.25 / mag];
}
// Diffuse relief plus two area lights. Bake only the lighting, keeping the
// albedo, cast shadows and touch highlight independent for UI state changes.
bake('lighting', side * 3, side, (px,py) => {
  const k = floor(px / side);
  const x = ((px % side) + 0.5) / 3 - 20, y = (py + 0.5) / 3 - 20;
  const d = depth(k, x, y);
  const [u,v,w] = normal(k, x, y);
  if (d < 0) return [0,0];
  const key = -0.45*u - 0.89*v;
  const spec = (a,b,c,p) => Math.max(0,(a*u+b*v+c*w)/length(a,b,c)) ** p;
  const band = (center, width) => exp(-(((d-center)/width)**2));
  let light;
  if (k === 0) {
    light = 0.43*key + 0.54*spec(-0.26,-0.63,1,30) + 0.5*spec(0.5,0.62,1,48)
      + 0.35*band(0.48,0.42) + 0.14*band(2.35,1.4) - 0.11*band(1.27,0.6)
      + 0.16*spec(-0.18,-0.16,1,60) + 0.05*noise();
  } else if (k === 1) {
    light = 0.48*key + 0.28*band(0.4,0.32) + 0.18*spec(-0.2,-0.7,1,50)
      - 0.11*band(1.75,0.3) + 0.05*noise();
  } else {
    const a = 2 * Math.atan2(y,x);
    light = 0.53*key + 0.46*band(0.48,0.42) - 0.24*band(1.65,0.32)
      + 0.18*sin(a-0.3) + 0.095*cos(2*a+0.56) + 0.13*spec(-0.4,-0.65,1,12);
  }
  return [light > 0 ? 255 : 0, 255*Math.abs(light)];
}, 2);


module.exports = textures;

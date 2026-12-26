// SPDX-License-Identifier: GPL-3.0-or-later
import {unit, overviewOpacity, rotationOpacity} from '../src/animation.js';

function check(value) {
  if (!Number.isInteger(value) || value < 0 || value > 255) throw Error('Invalid opacity');
}

const edges = [-Infinity, NaN, -400, -1.1, -0.01, 0, 0.5, 1, 1.02, 200, 255, 400, Infinity];
for (const a of edges) {
  check(rotationOpacity(a));
  for (const b of edges)
    for (const d of edges)
      for (const v of edges)
        check(overviewOpacity(a, b, d, v));
}
if (unit(-0.2) !== 0 || unit(1.1) !== 1 || overviewOpacity(255, 200, 1, -0.2) !== 255 ||
    overviewOpacity(255, 200, -1, 1) !== 200 || rotationOpacity(-1) !== 0 ||
    rotationOpacity(0) !== 255) throw Error('Unexpected transition');
print('Opacity bounds and animation endpoints passed');

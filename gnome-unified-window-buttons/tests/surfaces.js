// SPDX-License-Identifier: GPL-3.0-or-later
import {relativeRect, titleSource} from '../surfaces.js';

function check(condition, message) {
    if (!condition)
        throw new Error(message);
}

function layer(x, y, width, height, scale = 1) {
    return {
        rect: {x, y, width, height},
        texture: {get_width: () => width * scale, get_height: () => height * scale},
    };
}

// A client frame inset into a shadow buffer on a secondary monitor.
const buffer = {x: -1900, y: 80, width: 1800, height: 1200};
const frame = {x: -1800, y: 160, width: 1600, height: 1000};
const base = layer(0, 0, 1800, 1200);
const client = layer(100, 80, 1600, 1000);
const source = (...layers) => titleSource(layers, frame, buffer, 2);

const single = source(base);
check(single.texture === base.texture && single.x === 1316 && single.y === 80,
    'Single surface must retain its original buffer mapping');
const multi = source(base, client);
check(multi.texture === client.texture && multi.x === 1216 && multi.y === 0,
    'Topmost client must use local texture coordinates');
check(multi.geometry.end === single.geometry.end && multi.geometry.top === single.geometry.top,
    'Switching texture sources must not move the buttons');
check(source(client, base).texture === base.texture, 'Honor surface stacking order');

const header = layer(1200, 80, 500, 72, 0.5);
const body = layer(100, 152, 1600, 928);
const strip = source(base, header, body);
check(strip.texture === header.texture && strip.width === 192 && strip.height === 36 &&
    strip.x === 58 && strip.geometry.scale === 1, 'Independently scaled header and body');
check(strip.geometry.end / strip.geometry.sx === 1700 &&
    strip.geometry.top / strip.geometry.sy === 80, 'Scaled destination anchor');
check(source(base, client, layer(110, 80, 800, 120)).texture === client.texture,
    'Ignore unrelated content on the left');
check(!source(base, client, layer(1660, 80, 40, 40)), 'Do not see through a popup');
check(!source(base, {...client, texture: null}), 'Do not see through an unreadable surface');
check(!source(base, layer(100, 80, 1600, 1000, 3)), 'Reject unsupported scales');
check(!source(), 'Empty stack');
const transformed = relativeRect({x: -470, y: 240, width: 800, height: 500},
    {x: -520, y: 200, width: 900, height: 600}, buffer);
check(JSON.stringify(transformed) === JSON.stringify(client.rect), 'Parent transform');
print('Window surface selection, scaling, occlusion and alignment passed');

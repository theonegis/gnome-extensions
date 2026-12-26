// SPDX-License-Identifier: GPL-3.0-or-later
import {Selection} from '../apps.js';
import {detect, palette, SCAN_WIDTH, SCAN_HEIGHT} from '../controls.js';

function check(condition, message) {
    if (!condition)
        throw new Error(message);
}

function strip({pitch, barHeight, inset}, scale, {missing, solid, extra, wrong, gradient} = {}) {
    const width = Math.ceil(SCAN_WIDTH * scale);
    const height = Math.ceil(SCAN_HEIGHT * scale);
    const rowstride = width * 4 + 8;
    const pixels = new Uint8Array(rowstride * height).fill(255);
    const mark = (x, y) => {
        const i = y * rowstride + x * 4;
        pixels.fill(20, i, i + 3);
    };
    const r = Math.round(5 * scale);
    const y = Math.floor(barHeight * scale / 2);
    if (gradient) {
        for (let j = 0; j < height; j++)
            pixels.fill(255 - Math.floor(j / scale), j * rowstride, (j + 1) * rowstride);
    }
    if (extra)
        mark(width - Math.round((inset + pitch) * scale), y);
    // A separator and a busy content row directly below the title bar.
    for (let x = 0; x < width; x++) {
        if (2 * y < height)
            mark(x, 2 * y);
    }
    for (let i = 0; i < 3; i++) {
        if (i === missing)
            continue;
        const x = width - Math.round(((2.5 - i) * pitch + inset) * scale);
        for (let d = -r; d <= r; d++) {
            if (i === 0) {
                mark(x + d, y);
            } else if (i === 1) {
                for (let j = -r; j <= r; j++) {
                    if (solid || Math.abs(d) === r || Math.abs(j) === r)
                        mark(x + d, y + j);
                }
            } else {
                mark(x + d, y + d);
                if (!wrong)
                    mark(x + d, y - d);
            }
        }
    }
    return {width, height, rowstride, n_channels: 4, get_pixels: () => pixels};
}

// No desktop ID or application-specific metrics are passed to detect().
for (const [pitch, barHeight, inset] of [
    [32, 25, 1.5], [32, 34, 8], [32, 32, 7], [46, 38, 1],
    [44, 32, 0], [32, 36, 0], [37, 46, 16], [51, 54, 24],
]) {
    const spec = {pitch, barHeight, inset};
    for (const scale of [1, 1.5, 2]) {
        const match = detect(strip(spec, scale), scale);
        const label = JSON.stringify({...spec, scale});
        check(match && Math.abs(match.width - 3 * scale * pitch) <= 2, 'Width ' + label);
        check(Math.abs(match.height - barHeight * scale) <= 1, 'Height ' + label);
        check(Math.abs(match.inset - inset * scale) <= 1, 'Inset ' + label);
        check(match.bg.join() === '255,255,255', 'Title color ' + label);
        for (const invalid of [{missing: 0}, {missing: 1}, {missing: 2},
            {solid: true}, {extra: true}, {wrong: true}, {gradient: true}]) {
            check(!detect(strip(spec, scale, invalid), scale),
                'Unsafe overlay ' + label + JSON.stringify(invalid));
        }
    }
}
check(palette([20, 25, 30]).hover !== palette([235, 238, 240]).hover, 'Contrast');

const app = (id, wm) => ({get_id: () => id, get_startup_wm_class: () => wm});
const apps = [app('chatgpt.desktop'), app('a.desktop', 'shared'), app('b.desktop', 'shared')];
const selection = new Selection(apps, ['chatgpt.desktop', 'a.desktop', 'removed.desktop']);
check(selection.match(null, ['ChatGPT']) === 'chatgpt.desktop', 'Class fallback');
check(selection.match('a.desktop', ['shared']) === 'a.desktop', 'Other app opted in');
check(!selection.match('b.desktop', ['ChatGPT']), 'Explicit disabled launcher wins');
check(!selection.match(null, ['shared']), 'Ambiguous class');
check(!selection.match('removed.desktop', ['chatgpt']), 'Uninstalled launcher');
check(!new Selection(apps, []).match('chatgpt.desktop', ['ChatGPT']), 'All off');
print('Button detection, contrast and app selection passed');

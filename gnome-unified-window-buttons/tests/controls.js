// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import {Selection} from '../apps.js';
import {cornerPlacement, LIMIT, fittedScan, blankTitle, TitleDetector, detect, palette, SCAN_WIDTH, SCAN_HEIGHT} from '../controls.js';

function check(condition, message) {
    if (!condition)
        throw new Error(message);
}

function strip({pitch, barHeight, inset, scan}, scale, {missing, solid, extra, wrong, gradient, plates = 0} = {}) {
    const width = Math.ceil((scan?.width ?? SCAN_WIDTH) * scale);
    const height = Math.ceil((scan?.height ?? SCAN_HEIGHT) * scale);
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
        if (i < plates) {
            for (let dy = -12 * scale; dy <= 12 * scale; dy++) {
                for (let dx = -12 * scale; dx <= 12 * scale; dx++) {
                    if (Math.hypot(dx, dy) <= 12 * scale) {
                        const k = (y + dy) * rowstride + (x + dx) * 4;
                        pixels.fill(235, k, k + 3);
                    }
                }
            }
        }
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
        const scan = fittedScan(match, scale);
        check(detect(strip({...spec, scan}, scale), scale), 'Fitted crop ' + label);
        check(match.bg.join() === '255,255,255', 'Title color ' + label);
        for (const invalid of [{missing: 0}, {missing: 1}, {missing: 2},
            {solid: true}, {extra: true}, {wrong: true}, {gradient: true}]) {
            check(!detect(strip(spec, scale, invalid), scale),
                'Unsafe overlay ' + label + JSON.stringify(invalid));
        }
    }
}
for (const scale of [1, 1.5, 2]) {
    for (const [pitch, barHeight, inset] of [[46, 40, 90], [40, 88, 224], [68, 96, 8]]) {
        const wide = {pitch, barHeight, inset, scan: LIMIT};
        const whole = strip(wide, scale);
        const crop = {width: Math.round(192 * scale), height: Math.round(60 * scale)};
        const offset = (whole.width - crop.width) * 4;
        check(!detect({...whole, ...crop, get_pixels: () => whole.get_pixels().subarray(offset)}, scale),
            'Partial or out-of-range buttons accepted');
        const found = detect(whole, scale);
        check(found && Math.abs(found.inset - inset * scale) <= 1, 'Expanded inset');
        const scan = fittedScan(found, scale);
        check(detect(strip({...wide, scan}, scale), scale), 'Lost controls after shrinking');
        check(!detect(strip(wide, scale, {missing: 1}), scale), 'Incomplete expanded group');
    }
}
const compact = fittedScan({width: 120, height: 40, inset: 13}, 1);
check(compact.width === 137 && compact.height === 44, 'Compact crop');
// Even rows below the detected glyph band must be checked before masking.
const unsafe = strip({pitch: 40, barHeight: 40, inset: 13, scan: LIMIT}, 2);
const idx = 69 * unsafe.rowstride + (unsafe.width - 84) * 4;
unsafe.get_pixels().fill(0, idx, idx + 3);
check(!detect(unsafe, 2), 'Skipped lower edge of expanded mask');
check(palette([20, 25, 30]).hover !== palette([235, 238, 240]).hover, 'Contrast');

const app = (id, wm) => ({app: {get_id: () => id}, ids: [id], classes: [id.slice(0, -8), wm]});
const apps = [app('chatgpt.desktop'), app('a.desktop', 'shared'), app('b.desktop', 'shared')];
const selection = new Selection(apps, ['chatgpt.desktop', 'a.desktop', 'removed.desktop']);
check(selection.match(null, ['ChatGPT']) === 'chatgpt.desktop', 'Class fallback');
check(selection.match('a.desktop', ['shared']) === 'a.desktop', 'Other app opted in');
check(!selection.match('b.desktop', ['ChatGPT']), 'Explicit disabled launcher wins');
check(!selection.match(null, ['shared']), 'Ambiguous class');
check(!selection.match('removed.desktop', ['chatgpt']), 'Uninstalled launcher');
check(!new Selection(apps, []).match('chatgpt.desktop', ['ChatGPT']), 'All off');
// Different client frames may carry identical pixels. Reuse the result only
// while both the full sample and the texture scale are unchanged.
const detector = new TitleDetector();
const sample = (spec, options) => {
    const p = strip(spec, 2, options);
    return GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(p.get_pixels()),
        GdkPixbuf.Colorspace.RGB, true, 8, p.width, p.height, p.rowstride);
};
const spec = {pitch: 32, barHeight: 32, inset: 8};
const layout = detector.read(sample(spec), 2);
check(layout && detector.read(sample(spec), 2) === layout, 'Re-scanned identical title');
check(!detector.read(sample(spec), 1), 'Stale layout after scaling');
check(detector.read(sample(spec), 2), 'Did not recover after scaling');
check(!detector.read(sample(spec, {extra: true}), 2), 'Missed a new overlay');
check(detector.read(sample({...spec, inset: 20}), 2)?.inset === 40, 'Stale right edge');

for (const scale of [1, 2]) {
    const spec = {pitch: 36, barHeight: 34, inset: 0};
    const sample = strip(spec, scale, {plates: 3});
    check(!detect(sample, scale), 'Protect full-height GTK controls');
    sample.height = 35 * scale;
    const result = detect(sample, scale);
    check(result?.bg.join() === '255,255,255', 'Sample the gap between circular plates');
    for (const invalid of [{plates: 2}, {plates: 3, extra: true}, {plates: 3, gradient: true}]) {
        const unsafe = strip(spec, scale, invalid);
        unsafe.height = sample.height;
        check(!detect(unsafe, scale), 'Unsafe short title surface');
    }
}

// Wide native hit targets may remain highlighted underneath the overlay.
for (const scale of [1, 2]) {
    const bar = strip({pitch: 46, barHeight: 40, inset: 0}, scale);
    const pixels = bar.get_pixels();
    for (let y = 0; y < 40 * scale; y++) {
        for (let x = bar.width - 138 * scale; x < bar.width; x++) {
            const i = y * bar.rowstride + x * 4;
            if (y >= 39 * scale)
                pixels.fill(239, i, i + 3);
            else if (x < bar.width - 92 * scale && pixels[i] === 255)
                pixels.fill(235, i, i + 3);
        }
    }
    const detected = detect(bar, scale);
    check(detected?.edges?.join() === [0, 0, 0, detected.height - 39 * scale].join(), 'Cover full hover and preserve divider');
    for (let y = 0; y < 39 * scale; y++)
        pixels[y * bar.rowstride + bar.width * 4 - 1] = 0;
    check(detect(bar, scale)?.edges[2] >= 1, 'Transparent edge covered');
}
print('Button detection, hover edges, contrast and app selection passed');

const blank = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, 192, 60);
blank.fill(0x202122ff);
check(blankTitle(blank)?.join() === '32,33,34', 'opaque empty startup surface');
blank.new_subpixbuf(0, 15, 5, 1).fill(0xffffffff);
check(!blankTitle(blank), 'partial button at crop boundary');
blank.fill(0x20212200);
check(!blankTitle(blank), 'transparent surface');

for (const scale of [1, 1.5, 2]) {
    const near = detect(strip({pitch: 32, barHeight: 40, inset: 1}, scale), scale);
    const {shift, edges} = cornerPlacement(near, scale, false);
    check(shift === 4 * scale, 'Move close control inward');
    check(edges[1] >= 4 * scale && edges[2] + near.inset >= 6 * scale &&
        edges[2] + near.inset < near.clearance, 'Keep corner clear without revealing close');
    check(!cornerPlacement(near, scale, true).shift, 'Maximized controls moved');
    const far = detect(strip({pitch: 32, barHeight: 40, inset: 13}, scale), scale);
    check(cornerPlacement(far, scale, false).edges === far.edges, 'Unnecessary trim');
}

for (const scale of [1, 1.5, 2]) {
    const login = {pitch: 44, barHeight: 40, inset: 0};
    const onlyClose = options => {
        const data = strip(login, scale, options);
        const pixels = data.get_pixels();
        for (let y = 0; y < data.height; y++)
            pixels.fill(255, y * data.rowstride, y * data.rowstride + (data.width - 40 * scale) * 4);
        return data;
    };
    const bar = onlyClose();
    check(!detect(bar, scale), 'Never downgrade ordinary windows');
    const close = detect(bar, scale, true);
    check(close?.single && close.width === 32 * scale, 'Single close');
    check(!detect(onlyClose({wrong: true}), scale, true), 'Partial cross');
    check(!detect(strip(login, scale), scale, true), 'Three controls treated as close');
}

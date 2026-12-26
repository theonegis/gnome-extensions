// SPDX-License-Identifier: GPL-3.0-or-later

// All selection is done before sampling. This detector only uses geometry.
// Limit readback to the top-right corner, including room for right padding.
export const SCAN_WIDTH = 192;
export const SCAN_HEIGHT = 60;
export const SINGLE = {width: 112, height: 60};
export const INITIAL = {width: SCAN_WIDTH, height: SCAN_HEIGHT};
export const LIMIT = {width: 384, height: 112};

// Keep a logical margin for rounding and small changes in the native layout.
export function fittedScan(layout, scale) {
    if (layout.single) return SINGLE;
    return {
        width: Math.min(LIMIT.width, Math.ceil((layout.width + layout.inset) / scale) + 4),
        height: Math.min(LIMIT.height, Math.ceil(layout.height / scale) + 4),
    };
}

function background(pixels, stride, channels, width, scale) {
    const samples = [[], [], []];
    for (let y = 8; y <= 20; y += 4) {
        const row = Math.round(y * scale) * stride;
        for (let dx = 6; dx < 96; dx += 3) {
            const i = row + (width - Math.round(dx * scale)) * channels;
            for (let c = 0; c < 3; c++)
                samples[c].push(pixels[i + c]);
        }
    }
    return samples.map(a => a.sort((a, b) => a - b)[Math.floor(a.length / 2)]);
}

// Project a horizontal band onto the x axis. Group disconnected strokes
// (e.g. two overlapping restore boxes) without grouping adjacent buttons.
function rightmostGlyphs(ink, width, top, bottom, margin, countNeeded = 3) {
    const glyphs = [];
    let glyph = null;
    for (let x = width - margin - 1; x >= 0; x--) {
        let first = bottom, last = top - 1, count = 0;
        for (let y = top; y < bottom; y++) {
            if (ink[y * width + x]) {
                first = Math.min(first, y);
                last = y;
                count++;
            }
        }
        if (count) {
            if (!glyph)
                glyph = {right: x, top: first, bottom: last, count: 0};
            glyph.left = x;
            glyph.top = Math.min(first, glyph.top);
            glyph.bottom = Math.max(last, glyph.bottom);
            glyph.count += count;
        } else if (glyph) {
            const {left, right, top: t, bottom: b} = glyph;
            glyphs.unshift({...glyph, w: right - left + 1, h: b - t + 1,
                x: (left + right + 1) / 2, y: (t + b + 1) / 2});
            if (glyphs.length === countNeeded)
                return glyphs;
            glyph = null;
        }
    }
    return null;
}

function isCross(g, ink, width) {
    let diagonal = 0, reverse = 0, other = 0;
    for (let y = g.top; y <= g.bottom; y++) {
        for (let x = g.left; x <= g.right; x++) {
            if (!ink[y * width + x])
                continue;
            const dx = (x - g.left) / (g.w - 1);
            const dy = (y - g.top) / (g.h - 1);
            const a = Math.abs(dx - dy) < 0.22;
            const b = Math.abs(dx + dy - 1) < 0.22;
            if (a)
                diagonal++;
            if (b)
                reverse++;
            if (!a && !b)
                other++;
        }
    }
    return Math.min(diagonal, reverse) >= g.w * 0.75 && other <= g.count * 0.2 &&
        ink[Math.floor(g.y) * width + Math.floor(g.x)];
}

function measure(glyphs, ink, width, scale) {
    const [line, box, cross] = glyphs;
    const pitch = (cross.x - line.x) / 2;
    const cy = (box.y + cross.y) / 2;
    if (pitch < 28 * scale || pitch > 72 * scale ||
        Math.abs(box.x - line.x - pitch) > 2 * scale ||
        Math.abs(box.y - cross.y) > 2 * scale || Math.abs(line.y - cy) > 7 * scale ||
        cy < 11.5 * scale || cy > LIMIT.height / 2 * scale)
        return null;

    if (glyphs.some(g => g.w < 5 * scale || g.w > 17 * scale) ||
        line.h > 3 * scale || line.w < 2.5 * line.h ||
        [box, cross].some(g => g.h < 5 * scale || g.h > 17 * scale ||
            Math.abs(g.w - g.h) > 4 * scale))
        return null;
    if (box.count < box.w + box.h || box.count > box.w * box.h * 0.78 ||
        isCross(box, ink, width) || !isCross(cross, ink, width))
        return null;

    // Preserve the client's right margin. One rectangle owns both the
    // original glyphs and the replacement hit targets, at the measured y.
    const inset = Math.max(0, Math.round(width - cross.x - pitch / 2));
    const cover = Math.max(Math.round(3 * PITCH * scale),
        width - inset - Math.round(line.x - pitch / 2));
    if (width - inset - cover < 0 ||
        width - cross.x < 10 * scale)
        return null;
    return {inset, width: cover, height: Math.round(2 * cy)};
}

// Expand the verified interior across uniform edge strips. Compare each
// pixel to its inward neighbour, not the global title colour: a native
// hover can tint an entire button, including its outermost pixels.
function maskEdges(pixels, stride, channels, left, right, height, margin) {
    function expand(start, outward, step, length) {
        for (let remaining = margin; remaining > 0; remaining--) {
            start += outward;
            for (let n = 0, i = start; n < length; n++, i += step) {
                if (channels === 4 && (pixels[i + 3] < 250 || pixels[i - outward + 3] < 250))
                    return remaining;
                for (let c = 0; c < 3; c++) {
                    if (Math.abs(pixels[i + c] - pixels[i - outward + c]) > 3)
                        return remaining;
                }
            }
        }
        return 0;
    }
    const rows = height - 2 * margin;
    const firstRow = margin * stride;
    const l = expand(firstRow + (left + margin) * channels, -channels, stride, rows);
    const r = expand(firstRow + (right - margin - 1) * channels, channels, stride, rows);
    const x = (left + l) * channels;
    const cols = right - left - l - r;
    const t = expand(firstRow + x, -stride, channels, cols);
    const b = expand((height - margin - 1) * stride + x, stride, channels, cols);
    return [l, t, r, b];
}

// Only a genuinely blank first surface can be temporarily painted over.
// Never infer clickable controls from a partial glyph or a title-bar colour.
export function blankTitle(pixbuf, pixels = pixbuf.get_pixels()) {
    const {width, height, rowstride, n_channels: channels} = pixbuf;
    for (let y = 0; y < height; y++) {
        for (let i = y * rowstride; i < y * rowstride + width * channels; i += channels) {
            if ((channels === 4 && pixels[i + 3] !== 255) ||
                Math.abs(pixels[i] - pixels[0]) > 2 ||
                Math.abs(pixels[i + 1] - pixels[1]) > 2 ||
                Math.abs(pixels[i + 2] - pixels[2]) > 2)
                return null;
        }
    }
    return Array.from(pixels.slice(0, 3));
}

// Only used for windows lacking normal resize controls. Require a complete
// cross on a flat background and leave adjacent settings/menu icons alone.
function singleClose(ink, width, height, scale, bg, pixels, stride, channels) {
    for (let y = 14; y <= 26; y += 2) {
        const top = Math.round((y - 9) * scale);
        const bottom = Math.min(height, Math.round((y + 9) * scale));
        const [g] = rightmostGlyphs(ink, width, top, bottom, Math.round(7 * scale), 1) ?? [];
        if (!g || g.top <= top || g.bottom >= bottom - 1 ||
            g.w < 7 * scale || g.w > 14 * scale || Math.abs(g.w - g.h) > scale ||
            g.y < 14 * scale || g.y > 26 * scale || 2 * g.y > height ||
            width - g.x < 16 * scale || width - g.x > 30 * scale ||
            !isCross(g, ink, width))
            continue;
        const size = Math.round(PITCH * scale);
        const left = Math.round(g.x - size / 2);
        const inset = width - left - size;
        const pad = Math.round(3 * scale);
        if (inset < 0) continue;
        for (let row = pad; row < 2 * g.y - pad; row++) {
            for (let x = left + pad; x < left + size - pad; x++) {
                const i = row * stride + x * channels;
                if (ink[row * width + x] === 2) return null;
                if (x >= g.left && x <= g.right && row >= g.top && row <= g.bottom)
                    continue;
                for (let c = 0; c < 3; c++)
                    if (Math.abs(pixels[i + c] - bg[c]) > 6) return null;
            }
        }
        // Do not reinterpret a conventional maximize box or minus as a menu.
        const pair = rightmostGlyphs(ink, width, top, bottom, Math.round(7 * scale), 2);
        if (pair) {
            const prev = pair[0];
            if (g.x - prev.x < 28 * scale ||
                (prev.h <= 3 * scale && prev.w >= 5 * scale) ||
                (prev.w >= 6 * scale && prev.h >= 6 * scale &&
                 prev.count < prev.w * prev.h * 0.65 &&
                 [prev.left, prev.right].every(x => ink[prev.top * width + x]) &&
                 [prev.left, prev.right].every(x => ink[Math.floor(prev.y) * width + x]) &&
                 [prev.top, prev.bottom].every(r => ink[r * width + Math.floor(prev.x)])))
                return null;
        }
        return {single: true, bg, width: size, height: 2 * g.y, inset,
            clearance: width - g.right - 1, edges: [pad, pad, pad, pad]};
    }
    return null;
}

export function detect(pixbuf, scale, single = false, pixels = pixbuf.get_pixels()) {
    const {width, height, rowstride, n_channels: channels} = pixbuf;
    if (!Number.isFinite(scale) || scale < 0.7 || scale > 4 ||
        width < 3 * PITCH * scale || height < 22 * scale)
        return null;
    const bg = background(pixels, rowstride, channels, width, scale);
    // The detector runs synchronously. Avoid scanning every row of a large
    // fallback crop when the controls are near the top (or absent).
    const ink = new Uint8Array(width * height);
    let rows = 0;
    function ensureRows(end) {
        for (; rows < end; rows++) {
            const y = rows;
            for (let x = 0, i = y * rowstride; x < width; x++, i += channels) {
                const delta = Math.max(Math.abs(pixels[i] - bg[0]),
                    Math.abs(pixels[i + 1] - bg[1]), Math.abs(pixels[i + 2] - bg[2]));
                ink[y * width + x] = (channels === 4 && pixels[i + 3] < 220) ? 2 : Number(delta > 35);
            }
        }
    }

    if (single) {
        ensureRows(height);
        return singleClose(ink, width, height, scale, bg, pixels, rowstride, channels);
    }

    // Slide the band down so toolbars below a short title bar cannot
    // contaminate every estimate. Never accept a clipped glyph.
    for (let y = 12; y <= Math.min(LIMIT.height / 2, height / (2 * scale) + 2); y += 4) {
        const top = Math.round((y - 9) * scale);
        const bottom = Math.min(height, Math.round((y + 9) * scale));
        ensureRows(bottom);
        const glyphs = rightmostGlyphs(ink, width, top, bottom, Math.round(3 * scale));
        if (!glyphs || glyphs.some(g => g.top === top || g.bottom === bottom - 1))
            continue;
        const layout = measure(glyphs, ink, width, scale);
        if (!layout || layout.height > height)
            continue;
        // A short, separate title surface may have three permanent circular
        // backgrounds. Sample the gaps instead of the median (often a plate).
        const cy = Math.floor(layout.height / 2);
        const rgb = (x, y) => {
            const i = Math.floor(y) * rowstride + Math.floor(x) * channels;
            return [pixels[i], pixels[i + 1], pixels[i + 2]];
        };
        const gapColor = rgb((glyphs[0].x + glyphs[1].x) / 2, cy);
        const differs = (color, tolerance) =>
            color.some((v, c) => Math.abs(v - gapColor[c]) > tolerance);
        const radius = Math.round(10 * scale);
        const plates = height < Math.round(SCAN_HEIGHT * scale) &&
            Math.abs(height - layout.height) <= 2 * scale &&
            cy >= 16 * scale && width - glyphs[2].x >= 16 * scale &&
            glyphs.every(g => [-radius, radius].every(dx =>
                differs(rgb(g.x + dx, cy), 9) &&
                !differs(rgb(g.x + dx, cy - radius), 4) &&
                !differs(rgb(g.x + dx, cy + radius), 4)));
        for (const [a, b] of [[glyphs[0], glyphs[1]], [glyphs[1], glyphs[2]]]) {
            const row = Math.floor(layout.height / 2) * rowstride;
            const gap = row + Math.floor((a.x + b.x) / 2) * channels;
            const rim = row + Math.floor(b.x - 10 * scale) * channels;
            const dy = (Math.floor(layout.height / 2) - Math.round(4 * scale)) * rowstride;
            // A flat cover would also leave a visible seam on a gradient.
            if (bg.some((_, c) => (plates ? Math.abs(pixels[gap + c] - gapColor[c]) > 4 :
                Math.abs(pixels[gap + c] - pixels[rim + c]) > 9) ||
                Math.abs(pixels[gap - dy + c] - pixels[gap + dy + c]) > 4))
                return null;
        }
        const left = width - layout.inset - layout.width;
        const margin = Math.round(4 * scale);
        if (glyphs.some(g => g.left < left + margin || g.right >= width - layout.inset - margin ||
            g.top < margin || g.bottom >= layout.height - margin))
            return null;
        ensureRows(layout.height - margin);
        for (let row = margin; row < layout.height - margin; row++) {
            for (let x = left + margin; x < width - layout.inset - margin; x++) {
                // Reject transparency, adjacent menus and partial matches.
                const value = ink[row * width + x];
                if (value && (value === 2 || !glyphs.some(g =>
                    x >= g.left && x <= g.right && row >= g.top && row <= g.bottom)))
                    return null;
            }
        }
        const edges = maskEdges(pixels, rowstride, channels, left, width - layout.inset,
            layout.height, margin);
        // Never trim the mask into the native close glyph.
        const clearance = width - glyphs[2].right - 1;
        return {...layout, edges, clearance, bg: plates ? gapColor : bg};
    }
    return null;
}

// Zorin GTK 3 default-decoration, in logical pixels, from the right edge.
export const PITCH = 32;
export const DIAMETER = 24;
export const ICON_SIZE = 16;

// A compositor may round only the client surface, leaving sibling
// overlays square. Keep the corner clear even on opaque client textures.
export function cornerPlacement(layout, scale, maximized) {
    const {inset, clearance, edges} = layout;
    const safe = Math.round(6 * scale);
    if (maximized || inset >= safe)
        return {shift: 0, edges};
    // The first circle stays inside the original control group.
    const shift = Math.min((PITCH - DIAMETER) / 2 * scale, safe - inset);
    const trimmed = [...edges];
    trimmed[1] = Math.max(edges[1], Math.round(4 * scale));
    trimmed[2] = Math.max(edges[2], Math.min(safe, clearance - Math.ceil(scale)) - inset);
    return {shift, edges: trimmed};
}

export function palette(bg) {
    const light = bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114 > 142;
    const fg = light ? '0,0,0' : '255,255,255';
    return {
        background: 'rgb(' + bg.join(',') + ')',
        icon: 'rgba(' + fg + ',0.86)',
        hover: 'rgba(' + fg + ',0.125)',
        pressed: 'rgba(' + fg + ',0.20)',
    };
}

// A repaint can be anywhere in the client (video, blinking caret, etc.).
// Compare the bounded title crop in native code before scanning it in JS.
export class TitleDetector {
    read(pixbuf, scale, single = false) {
        const {width, height, rowstride, n_channels: channels} = pixbuf;
        const pixels = pixbuf.read_pixel_bytes();
        if (this.single === single && this.scale === scale && this.width === width && this.height === height &&
            this.stride === rowstride && this.channels === channels && this.pixels.equal(pixels))
            return this.layout;

        // Blank startup frames are common. Cache their colour with the pixels.
        // Extract once. get_pixels() on a GBytes-backed pixbuf can also
        // force a native copy to make the buffer writable.
        const data = pixels.get_data();
        this.blank = blankTitle(pixbuf, data);
        const layout = this.blank ? null : detect(pixbuf, scale, single, data);
        this.single = single;
        this.pixels = pixels;
        this.scale = scale;
        this.width = width;
        this.height = height;
        this.channels = channels;
        this.stride = rowstride;
        this.layout = layout;
        return layout;
    }
}

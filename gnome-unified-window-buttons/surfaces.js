// SPDX-License-Identifier: GPL-3.0-or-later
import {PITCH, INITIAL} from './controls.js';

// Clutter reports stage coordinates (including animations and the parent's
// child transform). Convert both edges into the window buffer's coordinates.
export function relativeRect(surface, window, buffer) {
    const x = buffer.width / window.width;
    const y = buffer.height / window.height;
    const left = (surface.x - window.x) * x;
    const top = (surface.y - window.y) * y;
    return {
        x: Math.round(left),
        y: Math.round(top),
        width: Math.round(left + surface.width * x) - Math.round(left),
        height: Math.round(top + surface.height * y) - Math.round(top),
    };
}

// Surfaces are in paint order, back to front. Read only the uppermost
// surface containing the frame's top-right corner. Smaller subsurfaces
// below or beside the buttons can reduce the visible area. Never reach
// through a foreground surface to activate controls hidden behind it.
export function titleSource(layers, frame, buffer, themeScale, scan = INITIAL) {
    const right = frame.x + frame.width - buffer.x;
    const top = frame.y - buffer.y;
    let width = Math.min(frame.width, scan.width * themeScale);
    let height = Math.min(frame.height, scan.height * themeScale);
    for (let i = layers.length - 1; i >= 0; i--) {
        const {rect, texture} = layers[i];
        const r = rect.x + rect.width;
        const b = rect.y + rect.height;
        if (rect.x >= right || r <= right - width || rect.y >= top + height || b <= top)
            continue;
        if (rect.y > top) {
            height = Math.min(height, rect.y - top);
            continue;
        }
        if (r < right) {
            width = Math.min(width, right - r);
            continue;
        }
        width = Math.min(width, right - rect.x);
        height = Math.min(height, b - top);
        if (!texture || width < 3 * PITCH * themeScale || height < 22 * themeScale)
            return null;

        const sx = texture.get_width() / rect.width;
        const sy = texture.get_height() / rect.height;
        const scale = sx * themeScale;
        if (scale < 0.7 || scale > 4 || Math.abs(sx - sy) > 0.05)
            return null;

        // Sample in texture pixels, but anchor painting to the window, not
        // to the (possibly inset or differently scaled) texture's origin.
        const end = Math.round((right - rect.x) * sx);
        const y = Math.round((top - rect.y) * sy);
        const x = Math.round((right - rect.x - width) * sx);
        return {
            texture, x, y, width: end - x,
            height: Math.round((top - rect.y + height) * sy) - y,
            geometry: {sx, sy, scale, themeScale, end: right * sx, top: top * sy, buffer},
        };
    }
    return null;
}

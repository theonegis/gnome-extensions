// SPDX-License-Identifier: GPL-3.0-or-later

// Fit and overview adjustments notify independently, so an intermediate
// animation sample may overshoot, even when both endpoints are valid.
export function unit(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function opacityByte(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round(value))) : 255;
}

export function overviewOpacity(active, inactive, distance, overview) {
  const mix = active + (inactive - active) * unit(Math.abs(distance));
  return opacityByte(255 + (mix - 255) * unit(overview));
}

export function rotationOpacity(pitch) {
  return opacityByte(255 * (1 - unit(Math.abs(pitch))));
}

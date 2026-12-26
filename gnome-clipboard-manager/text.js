// SPDX-License-Identifier: GPL-3.0-or-later
const aliases = ['text/plain;charset=utf-8', 'UTF8_STRING', 'text/plain'];
const metadata = new Set(['SAVE_TARGETS', 'TARGETS', 'TIMESTAMP', 'MULTIPLE',
    'STRING', 'TEXT', 'COMPOUND_TEXT']);
export function classify(types) {
    // Do not replace rich text, URI lists, images, or password-manager hints.
    const rich = types.some(t => /^text\/(html|rtf)|^application\/rtf/i.test(t));
    const names = types.filter(t => !metadata.has(t) &&
        !/^(text\/(html|rtf)|application\/rtf)(;|$)/i.test(t));
    if (names.some(t => !/^text\/plain(?:;\s*charset=utf-8)?$/i.test(t) && t !== 'UTF8_STRING'))
        return null;
    const mime = aliases.find(t => names.includes(t)) ?? names[0];
    if (!mime) return null;
    return {mime, bridge: !rich && (!names.includes('text/plain') || !names.includes('text/plain;charset=utf-8'))};
}

export function remember(history, text, limit) {
    if (history[0] === text && history.length <= limit) return history;
    return [text, ...history.filter(item => item !== text)].slice(0, limit);
}

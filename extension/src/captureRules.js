// Pure capture decisions, split out of capture.js so they can be tested
// under plain Node (tools/test/run.mjs). No GI, no shell imports, no state:
// every function here is a pure function of its arguments. capture.js owns
// the selection signal, the reads and the timers, and asks these functions
// what to do.
//
// Privacy rules these implement (docs/06 §6.3):
//  1. MIME targets are inspected BEFORE any content read (classifyOffer).
//  2. Offers marked x-kde-passwordManagerHint are never read.
//  3. The hint-less re-offer Mutter emits when the copying app exits is
//     suppressed by source type + a 30 s post-hint window (isLikelyReoffer).
//  4. Heuristic secret shapes are captured but rendered masked
//     (looksLikeSecret). These are whole-string shapes only: a short
//     password from an app that sets no hint is NOT recognised.

export const HINT_MIME = 'x-kde-passwordManagerHint';
export const REOFFER_WINDOW_S = 30;

export const SECRET_PATTERNS = [
    /^-----BEGIN [A-Z ]*PRIVATE KEY/,
    /^eyJ[\w-]+\.[\w-]+\./,                        // JWT
    /^(AKIA|ASIA)[0-9A-Z]{16}$/,                   // AWS access key
    /^gh[pousr]_[A-Za-z0-9]{36,}$/,                // GitHub tokens
    /^sk-[A-Za-z0-9_-]{20,}$/,                     // OpenAI-style keys
    /^xox[baprs]-/,                                // Slack tokens
    /^[A-Za-z0-9+/=_-]{40,}$/,                     // opaque long token
];

const TEXT_TARGETS = new Set([
    'UTF8_STRING', 'STRING', 'TEXT', 'COMPOUND_TEXT',
    'text/uri-list', 'x-special/gnome-copied-files',
]);

// Inspect an offer's MIME targets without reading any content.
//   sensitive    the password-manager hint is present: never read it
//   visibleMimes the targets minus the hint, sorted
//   hasText      some target can be read as text
//   imageMimes   the image/* targets, in visibleMimes order
export function classifyOffer(mimes) {
    const list = mimes || [];
    const sensitive = list.includes(HINT_MIME);
    const visibleMimes = list.filter((m) => m !== HINT_MIME).sort();
    const hasText = visibleMimes.some((m) => m.startsWith('text/') || TEXT_TARGETS.has(m));
    const imageMimes = visibleMimes.filter((m) => m.startsWith('image/'));
    return { sensitive, visibleMimes, hasText, imageMimes };
}

// The hint-less re-offer: emitted by mutter when the copying app exits.
// Heuristic, and honest about it: a memory-resident source (not a live
// Wayland/X11 client source) shortly after a hinted skip, with nothing
// legitimately captured in between, is treated as the re-offer.
export function isLikelyReoffer({ wasOwnSet, capturedSinceHint, now, lastHintedAt, isMemorySource }) {
    const inWindow = (now - lastHintedAt) < REOFFER_WINDOW_S;
    return !wasOwnSet && !capturedSinceHint && inWindow && isMemorySource;
}

export function looksLikeSecret(text) {
    return SECRET_PATTERNS.some((re) => re.test(text));
}

// Cap a text at `cap` UTF-16 code units without splitting a surrogate pair.
export function truncateText(text, cap) {
    if (text.length <= cap) return { text, truncated: false };
    let end = cap;
    if (end > 0 && end < text.length) {
        const code = text.charCodeAt(end - 1);
        if (code >= 0xD800 && code <= 0xDBFF)
            end--;   // don't split surrogate pair
    }
    return { text: text.slice(0, end), truncated: true };
}

// File copies (Nautilus & friends): uri lists arrive through the text read,
// either prefixed with the gnome-copied-files marker or as bare file://
// URIs. Normalised to one URI per line; kind is 'files' or null.
export function normalizeFileCopy(text) {
    if (/^x-special\/gnome-copied-files/.test(text)) {
        const uris = text.replace(/^x-special\/gnome-copied-files\n?/, '')
            .replace(/^(copy|cut|link)\n?/, '')
            .split('\0').filter(Boolean).join('\n');
        return { text: uris, kind: 'files' };
    }
    if (/^file:\/\//m.test(text))
        return { text, kind: 'files' };
    return { text, kind: null };
}

// Case-insensitive substring match on the app name OR its desktop app-id
// (docs/15 §2.6: ids are stable even when the display name is localised).
export function isExcludedApp(excluded, appName = '', appId = '') {
    const name = appName.toLowerCase();
    const id = appId.toLowerCase();
    return (excluded || []).some((e) => {
        if (!e) return false;
        const needle = e.toLowerCase();
        return name.includes(needle) || id.includes(needle);
    });
}

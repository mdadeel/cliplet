// The capture spine. The one rule (docs/05 P1): the owner-changed handler only
// schedules deferred work — no I/O, no decode, no loops beyond the gate checks.
//
// Privacy rules (docs/06 §6.3), implemented as pure functions in
// captureRules.js so they are tested under Node:
//  1. MIME targets are inspected BEFORE any content read.
//  2. Offers marked x-kde-passwordManagerHint are never read.
//  3. The hint-less re-offer Mutter emits when the copying app exits is
//     suppressed by source-type + a 30s post-hint window. Reading the re-offer
//     to hash it is deliberately NOT done — rule 1 wins over rule 3's wording.
//  4. Heuristic secret shapes are captured but rendered masked.
//
// Captures text, file lists and (opt-in, enable-image-capture) images.
// Images stay in memory only, capped at 8 MB each, and are never persisted.
//
// Every read is tagged with a generation number: disable(), a read timeout
// or a newer read bumps it, and a callback whose generation is stale
// returns before touching any state. Image transfers are also cancelled.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    HINT_MIME, classifyOffer, isLikelyReoffer, looksLikeSecret,
    truncateText, normalizeFileCopy, isExcludedApp,
} from './captureRules.js';

const DEBOUNCE_MS = 100;        // spec: 80–120 ms
const READ_TIMEOUT_S = 5;       // P8: one slow caller loses one entry, never the session
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;

export class ClipboardCapture {
    constructor({ settings, store, onChanged, multicopy = null }) {
        this._settings = settings;
        this._store = store;
        this._onChanged = onChanged;   // callback(entry|null) -> popup refresh / nothing
        this._multicopy = multicopy;   // {collecting, queue} — MultiCopy state (docs/15 §2.2)

        this._selection = null;
        this._ownerChangedId = 0;
        this._debounceId = 0;
        this._inFlight = false;
        this._pendingAfterFlight = false;
        this._pendingImageMimes = null;
        this._readDeadlineId = 0;
        this._readGen = 0;             // bumped to invalidate in-flight reads
        this._readCancellable = null;  // image transfer in flight

        this._lastHintedAt = 0;        // monotonic seconds
        this._capturedSinceHint = false;
        this._suppressOwnSet = false;  // our own clipboard writes must not re-capture
        this._logged = new Set();      // one log line per failure class (R14)
    }

    enable() {
        this._selection = global.display.get_selection();
        // P2: never observe before startup-complete — the connection itself is
        // cheap, but a capture storm at login must not queue reads. The guard
        // lives in _process().
        if (Main.layoutManager._startingUp) {
            this._startupId = Main.layoutManager.connect('startup-complete',
                () => this._connectSelection());
        } else {
            this._connectSelection();
        }
    }

    _connectSelection() {
        if (this._ownerChangedId) return;
        // Empirically verified on mutter 18 (headless harness): the signal
        // carries (type, newOwner, oldOwner).
        this._ownerChangedId = this._selection.connect('owner-changed',
            (selection, type, newOwner, oldOwner) => this._onOwnerChanged(type, newOwner));
    }

    disable() {
        if (this._startupId) {
            Main.layoutManager.disconnect(this._startupId);
            this._startupId = 0;
        }
        if (this._ownerChangedId) {
            this._selection.disconnect(this._ownerChangedId);
            this._ownerChangedId = 0;
        }
        this._selection = null;
        if (this._debounceId) {
            GLib.source_remove(this._debounceId);
            this._debounceId = 0;
        }
        this._cancelRead();
        this._inFlight = false;
        this._pendingAfterFlight = false;
        this._pendingImageMimes = null;
        this._logged.clear();
    }

    _onOwnerChanged(type, newOwner) {
        if (type !== Meta.SelectionType.SELECTION_CLIPBOARD) return;
        if (this._settings.get_boolean('pause-capture')) return;

        this._currentApp = this._sourceAppName();
        this._currentId = this._sourceAppId();

        // Coalesce: reset the debounce window instead of queueing (§05 P1).
        if (this._debounceId) GLib.source_remove(this._debounceId);
        this._debounceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DEBOUNCE_MS, () => {
            this._debounceId = 0;
            this._process(newOwner);
            return GLib.SOURCE_REMOVE;
        });
    }

    _process(newOwner) {
        if (Main.layoutManager._startingUp ?? false) return;   // P2
        if (!this._selection) return;

        const mimes = this._selection.get_mimetypes(Meta.SelectionType.SELECTION_CLIPBOARD);
        if (!mimes || mimes.length === 0) return;     // clipboard cleared — nothing to do

        // The own-set flag is consumed by the first offer after it, whatever
        // that offer turns out to be — it must never leak onto a later copy.
        const wasOwnSet = this._suppressOwnSet;
        this._suppressOwnSet = false;

        const now = GLib.get_monotonic_time() / GLib.USEC_PER_SEC;
        const { sensitive, hasText, imageMimes } = classifyOffer(mimes);

        if (sensitive) {
            this._lastHintedAt = now;
            this._capturedSinceHint = false;
            this._logOnce('hint', 'sensitive offer detected — not read');
            return;
        }

        // The hint-less re-offer (see isLikelyReoffer in captureRules.js).
        if (isLikelyReoffer({
            wasOwnSet,
            capturedSinceHint: this._capturedSinceHint,
            now,
            lastHintedAt: this._lastHintedAt,
            isMemorySource: this._isMemorySource(newOwner),
        })) {
            this._logOnce('reoffer', 'hint-less re-offer suppressed');
            return;
        }
        if (wasOwnSet) return;   // our own paste-path write — never history

        if (!hasText) {
            const hasImage = imageMimes.length > 0;
            if (hasImage && this._settings.get_boolean('enable-image-capture')) {
                this._readImage(imageMimes);
            } else if (hasImage) {
                this._logOnce('image', 'image offer — capture disabled (enable in Preferences)');
            }
            return;
        }

        this._readText();
    }

    _isMemorySource(owner) {
        if (!owner) return true;   // cleared/absent owner with mimetypes present: re-offer case
        try {
            const name = owner.constructor?.$gtype?.name || '';
            // Wayland/X11 client sources are named; unknown/base classes are
            // treated as compositor-internal (conservative).
            if (name === 'MetaSelectionSourceMemory') return true;
            if (name === 'MetaSelectionSourceWayland' || name === 'MetaSelectionSourceX11') return false;
            return name === 'MetaSelectionSource' || name === 'GObject_Object';
        } catch {
            return false;
        }
    }

    _readText() {
        if (this._inFlight) {
            this._pendingAfterFlight = true;
            this._pendingImageMimes = null;
            return;
        }
        this._inFlight = true;
        const gen = ++this._readGen;
        const clipboard = St.Clipboard.get_default();
        // St.Clipboard.get_text takes no cancellable: the generation check
        // drops a callback that arrives after a timeout or disable().
        clipboard.get_text(St.ClipboardType.CLIPBOARD, (clip, text) => {
            if (gen !== this._readGen) return;   // P8: timed out, superseded or disabled
            this._cancelReadDeadline();
            this._inFlight = false;
            try {
                this._onText(text);
            } finally {
                this._resumeAfterFlight();
            }
        });
        this._armReadDeadline('clipboard read timed out — entry dropped');
    }

    // P8: the callback lost its race with the timeout — drop this read.
    _armReadDeadline(message) {
        this._readDeadlineId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, READ_TIMEOUT_S, () => {
            this._readDeadlineId = 0;
            this._readGen++;
            this._readCancellable?.cancel();
            this._readCancellable = null;
            this._inFlight = false;
            this._pendingAfterFlight = false;
            this._logOnce('timeout', message);
            return GLib.SOURCE_REMOVE;
        });
    }

    // Image offers (docs/15 §2.3): read the raw bytes through St.Clipboard's
    // content path. Memory-only, 8 MB cap; decode happens lazily in the row.
    // One read at a time; a newer offer queues behind the flight and the
    // resumption must remember WHICH kind of read is pending — an image
    // offer queued behind a text read must not resume as a text read.
    _resumeAfterFlight() {
        if (!this._pendingAfterFlight) return;
        this._pendingAfterFlight = false;
        if (this._pendingImageMimes) {
            this._readImage(this._pendingImageMimes);
        } else {
            this._readText();
        }
    }

    _readImage(mimes) {
        if (this._inFlight) {
            this._pendingAfterFlight = true;
            this._pendingImageMimes = mimes;
            return;
        }
        this._inFlight = true;
        const gen = ++this._readGen;
        const cancellable = new Gio.Cancellable();
        this._readCancellable = cancellable;
        // Read through mutter's selection transfer — St.Clipboard's content
        // callback hands back a GLib.Bytes with broken ownership (get_size()
        // reads garbage), so the St path is unusable for anything but text.
        const selection = global.display.get_selection();
        const output = Gio.MemoryOutputStream.new_resizable();
        selection.transfer_async(Meta.SelectionType.SELECTION_CLIPBOARD, mimes[0],
            IMAGE_MAX_BYTES, output, cancellable, (sel, res) => {
                if (gen !== this._readGen) {
                    // timed out, superseded or disabled: finish quietly, keep nothing
                    try { sel.transfer_finish(res); } catch { /* cancelled */ }
                    return;
                }
                this._readCancellable = null;
                this._cancelReadDeadline();
                this._inFlight = false;
                try {
                    sel.transfer_finish(res);
                    output.close(null);
                    const bytes = output.steal_as_bytes();
                    this._onImage(bytes, mimes);
                } catch (e) {
                    this._logOnce('imgread', `image read failed: ${e.message}`);
                } finally {
                    this._resumeAfterFlight();
                }
            });
        this._armReadDeadline('image read timed out — entry dropped');
    }

    _onImage(bytes, mimes) {
        const size = bytes?.get_size?.() ?? bytes?.length ?? 0;
        if (!bytes || size === 0) return;
        if (size > IMAGE_MAX_BYTES) {
            this._logOnce('imgbig', 'image over 8 MB — dropped');
            return;
        }
        if (this._suppressOwnSet) {
            this._suppressOwnSet = false;
            return;
        }
        const app = this._currentApp || this._sourceAppName();
        const appId = this._currentId || this._sourceAppId();
        if (this._isExcluded(app, appId)) {
            this._capturedSinceHint = true;
            return;
        }
        const mime = mimes.find((m) => m.startsWith('image/')) || 'image/png';

        if (this._multicopy && this._multicopy.collecting) {
            const nextId = (this._store?._nextId) ? this._store._nextId++ : Date.now();
            this._multicopy.queue.push({ _id: nextId, text: '', app, time: Date.now(), masked: false, truncated: false, kind: 'image', bytes, mime });
            this._capturedSinceHint = true;
            this._onChanged(null);
            return;
        }

        const entry = this._store.add({
            text: '',
            app,
            time: Date.now(),
            kind: 'image',
            bytes,
            mime,
        });
        this._capturedSinceHint = true;
        this._onChanged(entry);
    }

    _cancelReadDeadline() {
        if (this._readDeadlineId) {
            GLib.source_remove(this._readDeadlineId);
            this._readDeadlineId = 0;
        }
    }

    // disable(): drop whatever read is in flight, its deadline included.
    _cancelRead() {
        this._readGen++;
        this._cancelReadDeadline();
        this._readCancellable?.cancel();
        this._readCancellable = null;
    }

    _onText(text) {
        if (text === null || text === undefined || text.length === 0) return;

        const app = this._currentApp || this._sourceAppName();
        const appId = this._currentId || this._sourceAppId();

        // App exclusions (docs/15 §1.3, hardened §2.6): matched against the
        // app NAME and its desktop app-ID — before anything touches the text.
        if (this._isExcluded(app, appId)) {
            this._capturedSinceHint = true;
            return;
        }

        const cap = this._settings.get_int('text-cap-kb') * 1024;
        let truncated;
        ({ text, truncated } = truncateText(text, cap));

        // Our own paste-path writes must not enter history.
        if (this._suppressOwnSet) {
            this._suppressOwnSet = false;
            return;
        }

        // File copies (Nautilus & friends): one URI per line, kind 'files'.
        let kind;
        ({ text, kind } = normalizeFileCopy(text));

        const masked = looksLikeSecret(text);

        // MultiCopy: while collecting, copies join the queue instead of the
        // history. The queue is merged on stop or pasted as one joined text.
        if (this._multicopy && this._multicopy.collecting) {
            const nextId = (this._store?._nextId) ? this._store._nextId++ : Date.now();
            this._multicopy.queue.push({ _id: nextId, text, app, time: Date.now(), masked, truncated });
            this._capturedSinceHint = true;
            this._onChanged(null);
            return;
        }

        const entry = this._store.add({
            text,
            app,
            time: Date.now(),
            masked,
            truncated,
            kind,
        });
        this._capturedSinceHint = true;
        this._onChanged(entry);
    }

    _sourceAppName() {
        try {
            const win = global.display.focus_window;
            if (!win) return '';
            const tracker = Shell.WindowTracker.get_default();
            const app = tracker.get_window_app(win);
            if (app) return app.get_name() || win.get_wm_class() || '';
            return win.get_wm_class() || '';
        } catch {
            return '';
        }
    }

    _sourceAppId() {
        try {
            const win = global.display.focus_window;
            if (!win) return '';
            const tracker = Shell.WindowTracker.get_default();
            const app = tracker.get_window_app(win);
            return app ? (app.get_id() || '') : '';
        } catch {
            return '';
        }
    }

    // Substring match on app name OR desktop app-id (§2.6: ids are stable
    // even when the display name is localized).
    _isExcluded(appName, appId = '') {
        const id = appId || this._sourceAppId();
        return isExcludedApp(this._settings.get_strv('excluded-apps'), appName, id);
    }

    // Called by the injector before it writes the clipboard on our behalf.
    markInternalSet() {
        this._suppressOwnSet = true;
    }

    // S33 residual hole: extension enabled while a secret is on the clipboard.
    // Arm the re-offer window immediately without reading anything.
    armReofferIfHinted() {
        const mimes = global.display.get_selection()
            .get_mimetypes(Meta.SelectionType.SELECTION_CLIPBOARD);
        if (mimes && mimes.includes(HINT_MIME)) {
            this._lastHintedAt = GLib.get_monotonic_time() / GLib.USEC_PER_SEC;
            this._capturedSinceHint = false;
        }
    }

    _logOnce(kind, message) {
        if (this._logged.has(kind)) return;
        this._logged.add(kind);
        console.log(`[cliplet] ${message}`);
    }
}

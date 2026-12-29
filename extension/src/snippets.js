// Snippets (docs/15 §2.1): user-authored, frequently used text. Always
// saved — deliberately so: snippets are written by the user on purpose,
// which puts them outside the D3 rule (clipboard residue stays off disk
// unless persist-history is turned on; see persist.js). The file lives in $XDG_CONFIG_HOME/cliplet/ and is
// owner-only (0600 in a 0700 directory; see privateFiles.js).
//
// No shell imports; used by both the shell process and the prefs process.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { configPath, restrictToOwner, writePrivateSync } from './privateFiles.js';

export class Snippets {
    constructor() {
        this._path = configPath('snippets.json');
        this._entries = [];
        this._loadedMtime = -1;
        // a file written by an older build may still be group/world-readable
        restrictToOwner(GLib.path_get_dirname(this._path));
        restrictToOwner(this._path);
        this._load();
    }

    get path() {
        return this._path;
    }

    _load() {
        // Guarded by mtime: the popup calls search() on every keystroke, and
        // the prefs window (a separate process) is the only other writer —
        // re-reading and re-parsing the file per keypress was a synchronous
        // disk read in the shell's main loop for nothing.
        try {
            const info = Gio.File.new_for_path(this._path).query_info(
                'time::modified', Gio.FileQueryInfoFlags.NONE, null);
            const mtime = info.get_modification_date_time().to_unix();
            if (this._loadedMtime === mtime)
                return;
            this._loadedMtime = mtime;
        } catch {
            // missing/unreadable file: keep what we have and try again later
            return;
        }
        try {
            const [, bytes] = GLib.file_get_contents(this._path);
            const parsed = JSON.parse(new TextDecoder().decode(bytes));
            if (Array.isArray(parsed)) {
                this._entries = parsed
                    .filter((s) => s && typeof s.name === 'string' && typeof s.text === 'string')
                    .map((s) => ({
                        name: s.name,
                        text: s.text,
                        _hay: `${s.name}\n${s.text}`.toLowerCase(),
                    }));
            }
        } catch {
            this._entries = [];   // missing or corrupt file — start empty
        }
    }

    _save() {
        try {
            const json = JSON.stringify(this._entries.map((s) => ({ name: s.name, text: s.text })), null, 2);
            writePrivateSync(this._path, json);
        } catch (e) {
            console.warn(`[cliplet] snippet save failed: ${e.message}`);
        }
    }

    list() {
        this._load();   // cross-process: prefs may have edited the file
        return this._entries.map((s) => ({ name: s.name, text: s.text }));
    }

    // Insert-or-update by name (names are the identity for the prefs editor).
    set(name, text) {
        const trimmed = name.trim();
        if (!trimmed) return null;
        const existing = this._entries.find((s) => s.name === trimmed);
        if (existing) {
            existing.text = text;
            existing._hay = `${existing.name}\n${text}`.toLowerCase();
        } else {
            this._entries.push({
                name: trimmed,
                text,
                _hay: `${trimmed}\n${text}`.toLowerCase(),
            });
        }
        this._save();
        return trimmed;
    }

    remove(name) {
        const before = this._entries.length;
        this._entries = this._entries.filter((s) => s.name !== name);
        if (this._entries.length !== before) this._save();
    }

    // Tokens matched against name + text, same style as the history search.
    search(query) {
        const q = query.trim().toLowerCase();
        this._load();
        if (!q) return this._entries.map((s) => ({ name: s.name, text: s.text }));
        const tokens = q.split(/\s+/);
        return this._entries
            .filter((s) => tokens.every((t) => (s._hay || `${s.name}\n${s.text}`).includes(t)))
            .map((s) => ({ name: s.name, text: s.text }));
    }
}

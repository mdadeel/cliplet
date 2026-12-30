// Owner-only storage for the files Cliplet keeps under
// $XDG_CONFIG_HOME/cliplet/ (history.json, snippets.json, jot.txt).
//
// Clipboard history, snippets and jot text are personal data: the directory
// is created 0700 and files are written with G_FILE_CREATE_PRIVATE (0600),
// so the result does not depend on the user's umask. Files and directories
// left behind by older builds (written with default modes) are tightened
// the next time they are loaded or saved.
//
// No shell imports; used by the shell process and the prefs process.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

export const PRIVATE_DIR_MODE = 0o700;
export const PRIVATE_FILE_MODE = 0o600;

const GROUP_OTHER_BITS = 0o077;

// $XDG_CONFIG_HOME/cliplet/<name>
export function configPath(name) {
    return GLib.build_filenamev([GLib.get_user_config_dir(), 'cliplet', name]);
}

// Clear the group/other permission bits of an existing path, leaving the
// owner bits alone. Symlinks are left untouched (NOFOLLOW_SYMLINKS: GIO
// refuses to chmod a link, and following it could change a file elsewhere).
// Returns true when the mode was changed; never throws.
export function restrictToOwner(path) {
    try {
        const file = Gio.File.new_for_path(path);
        const flags = Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS;
        const info = file.query_info('unix::mode', flags, null);
        const perms = info.get_attribute_uint32('unix::mode') & 0o7777;
        if ((perms & GROUP_OTHER_BITS) === 0)
            return false;
        file.set_attribute_uint32('unix::mode', perms & ~GROUP_OTHER_BITS, flags, null);
        return true;
    } catch {
        return false;   // missing, a symlink, or not ours — nothing to do
    }
}

// Create the directory (and any missing parents) as 0700, and tighten it if
// it already existed with a wider mode. Throws when it cannot be created.
export function ensurePrivateDir(dirPath) {
    if (GLib.mkdir_with_parents(dirPath, PRIVATE_DIR_MODE) !== 0)
        throw new Error(`cannot create ${dirPath}`);
    restrictToOwner(dirPath);
}

// Asynchronous atomic replace, owner-only. `onError(e)` is optional.
export function writePrivateAsync(path, text, onError = null) {
    ensurePrivateDir(GLib.path_get_dirname(path));
    const file = Gio.File.new_for_path(path);
    const bytes = new GLib.Bytes(new TextEncoder().encode(text));
    file.replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.PRIVATE, null, (f, res) => {
        try {
            f.replace_contents_finish(res);
            // GIO falls back to an in-place write for some existing files
            // (hard links, foreign owner), which keeps the old mode.
            restrictToOwner(path);
        } catch (e) {
            onError?.(e);
        }
    });
}

// Synchronous atomic replace, owner-only. Throws on failure.
export function writePrivateSync(path, text) {
    ensurePrivateDir(GLib.path_get_dirname(path));
    const file = Gio.File.new_for_path(path);
    file.replace_contents(new TextEncoder().encode(text), null, false, Gio.FileCreateFlags.PRIVATE, null);
    restrictToOwner(path);
}

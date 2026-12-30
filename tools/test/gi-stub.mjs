// Minimal `gi://GLib` + `gi://Gio` stand-in so the shell-free modules
// (emojiModule, store, transforms, persist, snippets, privateFiles,
// captureRules) can be imported and tested under plain Node. Every `gi://X`
// import resolves to this one module. Only the surface those modules
// actually touch is implemented.
//
// File I/O is backed by the real filesystem under the directory named by
// $CLIPLET_TEST_CONFIG_DIR (the harness points it at a fresh temp dir), so
// tests can assert real file modes. GIO semantics that matter are mirrored:
// replace_contents writes a temp file and renames it, with mode 0600 for
// FileCreateFlags.PRIVATE and otherwise the old file's mode (or 0666 minus
// the umask for a new file); source callbacks run synchronously.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as nodePath from 'node:path';

export class Variant {
    constructor(type, value) { this.type = type; this.value = value; }
    deep_unpack() { return this.value; }
    is_of_type() { return true; }
}

function sha256(str) { return createHash('sha256').update(str, 'utf8').digest('hex'); }

export const ChecksumType = { SHA256: 1 };
export const PRIORITY_DEFAULT = 0;
export const PRIORITY_DEFAULT_IDLE = 200;
export const SOURCE_REMOVE = false;
export const SOURCE_KEEP = true;
export const USEC_PER_SEC = 1000000;

export function compute_checksum_for_string(_type, str) { return sha256(str); }
export function compute_checksum_for_bytes(_type, bytes) { return sha256(String(bytes)); }
export function build_filenamev(parts) { return parts.join('/'); }
export function get_user_config_dir() { return process.env.CLIPLET_TEST_CONFIG_DIR || '/tmp/cliplet-test-config'; }
export function get_monotonic_time() { return Number(process.hrtime.bigint() / 1000n); }
export function timeout_add(_p, _ms, cb) { cb(); return 1; }
export function timeout_add_seconds(_p, _s, cb) { cb(); return 1; }
export function idle_add(_p, cb) { cb(); return 1; }
export function source_remove() {}
export function getenv() { return null; }
export function file_get_contents(path) { return [true, new Uint8Array(fs.readFileSync(path))]; }
export function file_set_contents(path, contents) { fs.writeFileSync(path, contents); return true; }
export function path_get_dirname(p) { return p.split('/').slice(0, -1).join('/'); }
export function find_program_in_path() { return null; }
export function mkdir_with_parents(path, mode) {
    try { fs.mkdirSync(path, { recursive: true, mode }); return 0; } catch { return -1; }
}

export class Bytes {
    constructor(data) { this._data = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data)); }
    get_data() { return this._data; }
    get_size() { return this._data.length; }
    toArray() { return this._data; }
}

// ------------------------------------------------------------------- Gio
export const FileCreateFlags = { NONE: 0, PRIVATE: 1, REPLACE_DESTINATION: 2 };
export const FileQueryInfoFlags = { NONE: 0, NOFOLLOW_SYMLINKS: 1 };

class FileInfo {
    constructor(st) { this._st = st; }
    get_attribute_uint32(attr) {
        if (attr !== 'unix::mode') throw new Error(`stub: unsupported attribute ${attr}`);
        return this._st.mode;
    }
    get_modification_date_time() {
        const s = Math.floor(this._st.mtimeMs / 1000);
        return { to_unix: () => s };
    }
}

class File {
    constructor(path) { this._path = path; }
    static new_for_path(path) { return new File(path); }
    get_path() { return this._path; }
    query_info(_attrs, flags, _cancellable) {
        const st = (flags & FileQueryInfoFlags.NOFOLLOW_SYMLINKS) ? fs.lstatSync(this._path) : fs.statSync(this._path);
        return new FileInfo(st);
    }
    set_attribute_uint32(attr, value, flags, _cancellable) {
        if (attr !== 'unix::mode') throw new Error(`stub: unsupported attribute ${attr}`);
        if ((flags & FileQueryInfoFlags.NOFOLLOW_SYMLINKS) && fs.lstatSync(this._path).isSymbolicLink())
            throw new Error('Cannot set permissions on symlinks');
        fs.chmodSync(this._path, value);
        return true;
    }
    make_directory_with_parents(_cancellable) {
        if (fs.existsSync(this._path)) throw new Error('exists');
        fs.mkdirSync(this._path, { recursive: true });
        return true;
    }
    delete(_cancellable) { fs.unlinkSync(this._path); return true; }
    replace_contents(contents, _etag, _backup, flags, _cancellable) {
        const data = contents instanceof Uint8Array ? contents : new TextEncoder().encode(String(contents));
        let mode = 0o666 & ~currentUmask();
        try { mode = fs.statSync(this._path).mode & 0o7777; } catch { /* new file */ }
        if (flags & FileCreateFlags.PRIVATE) mode = 0o600;
        const tmp = nodePath.join(nodePath.dirname(this._path), `.goutputstream-${process.pid}-${Math.random().toString(36).slice(2)}`);
        fs.writeFileSync(tmp, data, { mode });
        fs.chmodSync(tmp, mode);   // writeFileSync's mode is filtered by the umask; GIO's 0600 is not widened by it either
        fs.renameSync(tmp, this._path);
        return [true, null];
    }
    replace_contents_bytes_async(bytes, etag, backup, flags, cancellable, cb) {
        let error = null;
        try { this.replace_contents(bytes.get_data(), etag, backup, flags, cancellable); } catch (e) { error = e; }
        cb(this, { error });
    }
    replace_contents_finish(res) { if (res.error) throw res.error; return [true, null]; }
}

function currentUmask() {
    // process.umask() with no argument is deprecated; set-and-restore instead
    const old = process.umask(0o022);
    process.umask(old);
    return old;
}

export { File };

export default {
    Variant, ChecksumType, PRIORITY_DEFAULT, PRIORITY_DEFAULT_IDLE,
    SOURCE_REMOVE, SOURCE_KEEP, USEC_PER_SEC,
    compute_checksum_for_string, compute_checksum_for_bytes,
    build_filenamev, get_user_config_dir, get_monotonic_time,
    timeout_add, timeout_add_seconds, idle_add, source_remove, getenv,
    file_get_contents, file_set_contents, path_get_dirname, find_program_in_path,
    mkdir_with_parents, Bytes,
    File, FileCreateFlags, FileQueryInfoFlags,
};

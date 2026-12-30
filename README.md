<div align="center">
  <img src="assets/cliplet-logo.png" width="120" alt="Cliplet logo — stacked clipboard cards with a spark on a blue rounded square" />

# Cliplet

**Clipboard history & emoji picker in one popup — for GNOME Shell 50**

[![GNOME Shell 50](https://img.shields.io/badge/GNOME%20Shell-50-3584e4)](https://gnome.org)
[![Session](https://img.shields.io/badge/session-Wayland-4a90d9)](https://wayland.freedesktop.org)
[![Network](https://img.shields.io/badge/network-none-2ea44f)](#privacy--security)
[![Language](https://img.shields.io/badge/language-GJS%20%28JavaScript%29-f09662)](https://gjs.guide)

</div>

Cliplet is a **clipboard manager for GNOME and Linux** that keeps your **clipboard
history** and an **emoji picker** in one fast, keyboard-first popup — with
snippets, text transforms, MultiCopy collection, OCR and a jot pad built in.
It runs entirely inside GNOME Shell as a **GJS extension on Wayland**:
no daemons, no network access, no telemetry, and secrets from password
managers are never stored.

## Why Cliplet

GNOME has been Wayland-only since GNOME 50, and clipboard managers that
work outside the shell fight the compositor for every paste. Cliplet reads
and pastes **from inside the shell** — history capture, emoji insert and
paste injection are native, so there is no clipboard-watcher process, no
paste proxy, and no per-app fragility.

## Features

- **One popup, two modes** — `[ Clipboard | Emoji ]` segmented switcher;
  search across both, keyboard-first navigation, pointer-complete.
- **Clipboard history** — bounded recents with pins, dedupe, per-row app and
  age metadata, image rows (opt-in, memory-only, ≤8 MB), file/URI entries,
  day grouping, right-click row menus.
- **Paste anywhere** — rows paste via virtual keyboard injection at the
  cursor; `Enter` pastes, click copies (mode shown live in the footer).
- **MultiCopy queue** — Ctrl+click rows to collect, paste-all joins with
  newlines.
- **Text transforms** — 9 pure transforms (case, trim, sort, dedupe, …)
  applied from the row menu, undoable with Ctrl+Z.
- **Snippets** — user-authored, saved to `~/.config/cliplet/snippets.json`,
  pasted without entering history.
- **Emoji picker** — categories, search (exact-name ranked above substring),
  all five skin tones, recents/favourites, plus kaomoji and symbol extras.
  Inserts at the cursor on click — Windows behaviour, no double-click needed.
  Text is committed through the shell's input method when the target app
  supports it, so insertion lands in about a frame and **your clipboard is
  left alone**; apps without text-input support fall back to a clipboard +
  injected paste chord.
- **Jot Pad** — always-on-top scratch text with debounced autosave to
  `~/.config/cliplet/jot.txt`.
- **OCR** — select a screen region, tesseract reads it into history
  (opt-in; requires `tesseract` installed locally; graceful install-hint
  toast when absent).
- **Panel indicator** — top-bar entry point with the Cliplet glyph: open
  popup (both modes), pause capture, jot pad, preferences; hidden entirely
  when all modules are off.
- **Shortcut conflict handling** — before binding, Cliplet names the owner
  of a held chord and offers an explicit, reversible takeover instead of
  failing silently.

## Keyboard shortcuts

| Action | Default | |
|---|---|---|
| Open clipboard history | `Super+V` | rebindable |
| Open emoji picker | `Super+.` | rebindable |
| OCR screen region | unbound | assign in Preferences |
| Toggle Jot Pad | unbound | assign in Preferences |

All chords are rebindable in **Preferences → Shortcuts**, where a held chord
is reported with its named owner and a take-over action.

## Install (GNOME Shell 50 — Ubuntu 26.04, Fedora, Arch)

```sh
# from a checkout of this repo
ln -s "$PWD/extension" ~/.local/share/gnome-shell/extensions/cliplet@review.local
glib-compile-schemas extension/schemas/     # required — the compiled schema is not committed
# then: re-login, enable "Cliplet" in the Extensions app
```

Requires GNOME Shell 50 (ESM extension, `settings-schema` metadata key).
`extension/schemas/gschemas.compiled` is a build artefact and is deliberately
not in git: GNOME Shell loads it as-is and never recompiles it, so a committed
copy silently overrides the XML the moment the two disagree. Re-run
`glib-compile-schemas` after pulling a schema change.

### Uninstall and remove data

```sh
gnome-extensions disable cliplet@review.local
rm ~/.local/share/gnome-shell/extensions/cliplet@review.local   # the symlink
rm -r ~/.config/cliplet/                                        # optional: your data
dconf reset -f /org/gnome/shell/extensions/cliplet/             # optional: settings
```

Cliplet writes only these files outside the extension directory, all in
`~/.config/cliplet/` (directory `0700`, files `0600`):

| File | Written when | Contents |
|---|---|---|
| `history.json` | only with `persist-history` on; deleted when it is turned off | text history (no images, no masked entries) |
| `snippets.json` | you add or edit a snippet | your snippets |
| `jot.txt` | you type in the Jot Pad | the Jot Pad text |

It also changes another component's settings in one case: the explicit
**Take over** action in a shortcut-conflict notification releases the named
custom shortcut in `org.gnome.settings-daemon.plugins.media-keys`; the
previous binding is recorded and can be restored in **Preferences →
Shortcuts**.

## Privacy & security

- **No network, ever.** No telemetry, no sync, no downloads.
- Clipboard contents live in memory; secrets from password managers are
  detected by app hint (`x-kde-passwordManagerHint`) and never read or stored.
- Disk persistence is opt-in (`persist-history`) and text-only — images and
  masked secrets are never written. Turning it off deletes the file. Files
  under `~/.config/cliplet/` are readable by your user only (`0600` in a
  `0700` directory).
- **Limits of the secret heuristics.** Without the password-manager hint,
  Cliplet masks only whole-clip shapes such as private-key headers, JWTs and
  well-known API-token formats. A short password copied from an app that sets
  no hint is stored and shown like any other text. For those apps use
  **Pause capture** (panel menu) or add the app to `excluded-apps`
  (Preferences).
- Image capture is opt-in (`enable-image-capture`), memory-only, 8 MB per
  image.

## FAQ

**Does Cliplet work on X11?**
No — and that is deliberate. GNOME 50 removed the X11 session, and reading
the clipboard plus pasting into other apps can only be done reliably inside
the GNOME Shell Wayland process, which is exactly where Cliplet lives.

**Does inserting an emoji overwrite my clipboard?**
No, not in apps with text-input support: the glyph is committed through the
shell's input method, the same way GNOME's own on-screen emoji picker does it.
Apps without text-input (typically X11 clients) fall back to putting the glyph
on the clipboard and injecting a paste chord.

**Where is my clipboard data stored?**
In memory, bounded by the history limit. Nothing touches the disk unless
you enable `persist-history`, which writes text-only history (no images, no
masked secrets) to `~/.config/cliplet/history.json`. Disabling it deletes
the file.

**Does Cliplet connect to the internet?**
Never. There is no update check, no telemetry, no remote content.

**Why does Cliplet warn that Super+V is already taken?**
Stock GNOME and launcher apps can own the same chord. Cliplet names the
owner (for example a custom launcher binding) and offers a one-click,
reversible takeover instead of binding silently or failing quietly.

**What does the OCR feature need?**
The `tesseract` binary installed locally, plus the language packs you want
(`ocr-language` setting, e.g. `eng`). OCR is opt-in and runs entirely on
your machine.

## Repository layout

```
extension/   the GNOME Shell extension (ESM, gjs) — source of truth
tools/       python + node pipeline that composes and rasterises the
             design mockups (previews are workspace assets, not shipped)
tools/test/  dependency-free test + perf harness for the shell-free modules
assets/      brand art — README logo, social preview card
```

## Development

```sh
node tools/test/run.mjs                  # test harness (Node >= 20.11, no installs):
                                         # emoji index/search, store, transforms,
                                         # capture rules, persistence + file modes,
                                         # snippets, packaging invariants, and a
                                         # before/after perf report
glib-compile-schemas --strict extension/schemas/   # after ANY schema change
python3 tools/gen_emoji_data.py          # regenerate extension/src/emojiData.js
                                         # (needs Python ≥ 3.12 for Unicode 15 names)
```

`emojiModule.js`, `store.js`, `transforms.js`, `captureRules.js`,
`privateFiles.js`, `snippets.js` and `persist.js` keep out of `resource:///`
on purpose: the harness maps `gi://` imports to a small stub
(`tools/test/gi-stub.mjs`, with file I/O backed by a temporary directory) and
imports them under plain Node, and it fails on any module that reaches for
shell internals.

CI (`.github/workflows/ci.yml`) runs the harness, a strict schema compile and
`py_compile` on the Python tools for every push and pull request. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the pull-request checklist and
[SECURITY.md](SECURITY.md) for reporting vulnerabilities.

**Timing the shell side.** `extension/src/perf.js` is an opt-in probe — free
unless `CLIPLET_PERF=1` is in the shell's environment:

```sh
systemctl --user set-environment CLIPLET_PERF=1   # then log out and back in
journalctl -f -o cat /usr/bin/gnome-shell | grep 'cliplet:perf'
```

It reports `popup.open`, `emoji.search`, `emoji.refresh` (entries vs live
cells) and `insert` with the delivery path actually used
(`input-method` or `clipboard+chord`) and its latency.

The rendered mockup gallery (`previews/`) and the research & design review
docs (`docs/`) are kept out of the repository; their sources (`tools/svg/`,
`tools/emoji/`) are tracked. Regenerate the gallery locally with
`cd tools && npm ci && node build.js` (or `python3 tools/gen.py` for SVGs
only); `tools/check.py` enforces layout and content invariants. Emoji
artwork used by the mockups is Google's Noto 3D emoji set (SIL OFL 1.1);
the extension itself ships no emoji artwork — it renders through the
user's system emoji font.

## Status

Review build: popup, capture, injection, snippets, transforms, MultiCopy,
images, OCR and the jot pad are implemented and verified headless on
GNOME Shell 50.1 (Ubuntu 26.04). Persistence is opt-in; images are
memory-only by design.

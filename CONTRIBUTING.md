# Contributing to Cliplet

Thanks for helping. Cliplet is a GNOME Shell 50 extension written in GJS
(ES modules), with a small Python + Node pipeline for design mockups.

## Set up

```sh
git clone <your fork> && cd cliplet
ln -s "$PWD/extension" ~/.local/share/gnome-shell/extensions/cliplet@review.local
glib-compile-schemas extension/schemas/
# log out and back in (Wayland), then enable Cliplet in the Extensions app
```

Watch the shell log while you work:

```sh
journalctl -f -o cat /usr/bin/gnome-shell | grep -i cliplet
```

## Checks before a pull request

All of these run in CI as well:

```sh
node tools/test/run.mjs                                  # Node >= 20.11, no installs
glib-compile-schemas --strict --dry-run extension/schemas/
python3 -m py_compile tools/*.py
```

The harness imports the shell-free modules (`store`, `emojiModule`,
`transforms`, `captureRules`, `persist`, `snippets`, `privateFiles`) under
plain Node through a `gi://` stub. Keep those modules free of
`resource:///` imports, and add a test there when you change one of them.

Changes to anything that runs in the shell (`extension.js`, `popup.js`,
`capture.js`, `injector.js`, …) cannot be tested under Node. Test them in a
real GNOME Shell 50 session, including **disable and re-enable** (the lock
screen does exactly that), and check the journal for errors.

## Rules of the house

- **Privacy first.** Never read an offer that carries the password-manager
  hint, never write masked entries or images to disk, and keep files under
  `~/.config/cliplet/` owner-only (use `src/privateFiles.js`).
- **No network access** and no new runtime dependencies.
- **enable()/disable() symmetry.** Every signal, main-loop source, grab and
  async operation started in `enable()` is released or cancelled in
  `disable()`.
- Do not edit `extension/src/emojiData.js` by hand; regenerate it with
  `python3 tools/gen_emoji_data.py`.
- Do not commit `extension/schemas/gschemas.compiled` (it is a build
  artefact).
- Keep commits small and focused, with a message that says why.

## Reporting bugs and ideas

Use the issue templates. For security problems, follow
[SECURITY.md](SECURITY.md) instead of opening a public issue.

## What and why

<!-- What does this change, and why is it needed? Link the issue if there is one. -->

## How it was tested

- [ ] `node tools/test/run.mjs` passes
- [ ] `glib-compile-schemas --strict --dry-run extension/schemas/` passes (if the schema changed)
- [ ] Tested in a GNOME Shell 50 session, including disable and re-enable, with no errors in the journal (if shell code changed)

## Privacy and lifecycle

- [ ] No new network access and no new runtime dependency
- [ ] Hinted offers are still never read; masked entries and images are still never written to disk
- [ ] Every signal, source and async operation added is released or cancelled in `disable()`
- [ ] README updated if behaviour, settings or files on disk changed

# Security policy

Cliplet runs inside the GNOME Shell process and sees everything you copy, so
security reports are taken seriously.

## Supported versions

Only the latest commit on `main` is supported. Cliplet targets GNOME Shell 50.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Report it privately through GitHub: open the repository's **Security** tab
and choose **Report a vulnerability**. Include:

- what an attacker can do, and under which conditions
- steps to reproduce (GNOME Shell version, distribution, the apps involved)
- whether clipboard contents, files under `~/.config/cliplet/`, or other
  users on the same machine are affected

You should get a first answer within a week. Please give the maintainer a
reasonable time to release a fix before disclosing the issue.

## Scope

In scope, for example:

- clipboard contents captured despite the password-manager hint
  (`x-kde-passwordManagerHint`), an excluded app, or **Pause capture**
- masked entries or images written to disk
- `~/.config/cliplet/` files readable by other local users
- paste injected into a window other than the one that had focus
- any network access (Cliplet has none by design)

Known limits that are documented, not vulnerabilities:

- the secret heuristics recognise only whole-clip token shapes; a short
  password copied from an app that sets no hint is stored like any other
  text (see the README's *Privacy & security* section)
- Cliplet trusts the local user session; another process running as you can
  read your clipboard and your files anyway

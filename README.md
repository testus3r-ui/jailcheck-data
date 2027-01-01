# JailCheck status data

`status.json` contains the curated assessments used by the JailCheck app. The app loads it when opened and during background checks. Every day, a small script looks for new tweak tools, new versions and news about the protections.

This repository contains only text, links and that script: no exploits, no jailbreak software and no IPAs. JailCheck is not affiliated with Apple or with any of the linked projects.

| File | Purpose |
| --- | --- |
| `status.json` | Status data. It must stay in the top folder, because the app expects it there |
| `tools/watch.py` | Daily check, see below |
| `tools/watch_state.json` | What the daily check remembers: approved project and account numbers, ignored findings, fingerprints of the evidence |
| `tools/test_watch.py` | Tests for the daily check |
| `.github/workflows/watch.yml` | Runs the daily check |

## What is listed

- **Protections** (`entries`): what is documented about kernel, PAC, PPL, SPTM and MIE for a given iOS version.
- **Tweak tools** (`tweakTools`): tools that work without a full jailbreak. A tool is only listed if its source code is public, its developer has a track record, and the developer states the supported versions.
- **Checked domains** (`trustedHosts`): the app does not open links to any other domain found in AppleDB.

Being listed is not a security guarantee. The source code of the version named in `checked` has been read, but that is not a full audit. Nobody can tell for certain that a download was built from exactly that source code. Supported versions are the developers’ own statements.

## New tools

A person decides about every tool. It should meet all of these points:

- The source code is public and has an open-source licence. Nothing in it is unexplained, such as network access, use of personal data or ready-made programs.
- The developer has been on GitHub for at least two years and is known there.
- The tool has been public for at least 30 days. Strong evidence can shorten this.
- Several independent people report that it works on real devices.
- Apple has not closed the hole in the versions it names.

Until then, a tool can be listed with `"pending": true`. The app (version 1.0, build 2 or later) then shows it as “New, not checked yet” without a link, does not count it in the result and does not notify anyone about it. Older builds ignore the mark.

## Checked versions and reports

- `checked` names the release whose source code has been read, the date, and a fingerprint of every file in that release. The app shows the version and says that newer ones have not been checked yet.
- `reports` lists successful tests: the model, the build and a link to the exact statement. They only count if a tweak really worked on a finished iOS version. The app then shows “Confirmed by testers” and the link. What the developer calls experimental stays experimental.

The app uses both from version 1.0, build 7. Older builds ignore them.

## Protections

For each protection, the app says whether a way past it is documented. A person decides about every change:

- Evidence only comes from Apple or from the developers’ own projects with public source code. An announcement is not enough.
- Several independent people report that it works on real devices, or a well-known jailbreak uses it.
- It is clear which chips and iOS versions it covers.

Without evidence the state is `unverified`, and the app shows “Not verifiable”.

## Daily check

GitHub runs `tools/watch.py` twice a day, because it sometimes skips a scheduled run. It never adds or approves anything. It can only

- **remove a tool** if its project is gone, was replaced or belongs to another account. Its address moves to `blockedLinks`, and the app no longer links it anywhere,
- **open an issue** if
  - it finds a new tool, or a pending tool is ready for review,
  - a listed tool has a newer version than the checked one, but only once for each checked version,
  - the files of a checked version were replaced, added or deleted,
  - the README of a listed tool names other iOS versions,
  - a project claims at the top of its README to get past a protection, or into the kernel of a newer iOS version,
  - the evidence for a protection changed, meaning the sentences about protections in the linked README or release notes,
  - AppleDB links a domain that has not been checked.

The owner of this repository is assigned to every issue and gets a notification from GitHub. If GitHub does not answer clearly, nothing changes and the run is marked as failed.

- **Ignore a finding for good:** close its issue.
- **Run it now:** Actions → Daily check → Run workflow.
- **Try it without changing anything:** `python3 tools/watch.py --dry-run`
- **Tests:** `python3 -m unittest discover --start-directory tools --buffer`

## Editing

1. Open and edit `status.json`.
2. Set `updated` to today’s date (`YYYY-MM-DD`). The app ignores a file that is older than the one it ships with.
3. Commit. It can take a few minutes until the app sees the change.

## Rules

- Every text is available in German (`de`) and English (`en`).
- `state` is `documented`, `partial` or `unverified`. Without evidence it is always `unverified`.
- `files` in `checked` contains the `digest` of every file, as shown at `https://api.github.com/repos/OWNER/NAME/releases/tags/VERSION`. Old files have none. For them, use `id:` followed by the `id`.
- Evidence and reports may only come from `apple.com` or `github.com`. Otherwise the app rejects the whole file and keeps the last valid version.

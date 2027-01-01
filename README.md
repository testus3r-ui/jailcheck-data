# JailCheck status data

`status.json` contains the curated assessments used by the JailCheck app. The app loads it when opened and during background checks. Every day, a small script looks for new tweak tools, new versions and news about the protections.

This repository contains only text, links and that script: no exploits, no jailbreak software and no IPAs. JailCheck is not affiliated with Apple or with any of the linked projects.

| File | Purpose |
| --- | --- |
| `status.json` | Status data. It must stay in the top folder, because the app expects it there |
| `tools/watch.py` | Daily check, see below |
| `tools/watch_state.json` | What the daily check remembers: project and account numbers of the linked projects, ignored findings, fingerprints of the evidence |
| `tools/test_watch.py` | Tests for the daily check |
| `.github/workflows/watch.yml` | Runs the daily check |

## What is listed

- **Protections** (`entries`): what is documented about kernel, PAC, PPL, SPTM and MIE for a given iOS version.
- **Tweak tools** (`tweakTools`): tools that work without a full jailbreak. A tool is only listed if its source code is public, its developer has a track record, and the developer states the supported versions.
- **Checked domains** (`trustedHosts`): the app does not open links to any other domain found in AppleDB.

Being listed is not a security guarantee. The source code of the version named in `checked` has been read, but that is not a full audit. Nobody can tell for certain that a download was built from exactly that source code. Supported versions are the developers’ own statements.

## New tools

The daily check looks for new tools on GitHub, but not on social media because of fake posts. A find has to meet all of these rules:

- The source code is public and has an open-source licence.
- The project and its first download are at least 30 days old.
- The developer’s account is at least two years old.
- The project and the developer have a certain following: at least 100 stars and 100 followers.
- The README names the supported iOS versions and uses at least two terms that are typical of such tools, for example “respring” and “sandbox escape”.

It only looks at projects that are less than 400 days old and were updated in the last 120 days.

A find then appears in the app as **“New, not checked yet”**, without a link (`"pending": true`). It does not count in the result, and nobody is notified about it. The app shows it for the iOS versions in the first clear range in the README. If there is no clear range, or something else is unusual, the find is only reported here.

A person looks at the finds about once a week. A tool only gets a link once it has been approved:

- Nothing in the source code is unexplained, such as network access, use of personal data or ready-made programs.
- Several independent people report that it works on real devices.
- The hole it uses is still open in the versions it names.

The rules can change, and strong evidence can shorten the 30 days. Tools can also be added by hand, as long as a person has checked them in the same way or they are marked as not checked yet.

The app knows the mark since version 1.0, build 2. Older builds ignore it.

## Checked versions and reports

- `checked` names the release whose source code has been read, the date, and a fingerprint of every file in that release. The app shows the version and says that newer ones have not been checked yet.
- `reports` lists successful tests: the model, the build and a link to the exact statement. They only count if a tweak really worked on a finished iOS version. The app then shows “Confirmed by testers” and the link. What the developer calls experimental stays experimental.

The app uses both from version 1.0, build 7. Older builds ignore them. Since build 14, only `reports` make the app show “Confirmed by testers”. Builds before that also trust the developer’s device table.

## Device tables

- `targets` lists the models and builds the developer names. If a tool has a `matrixURL`, the app reads the developer’s own table instead and uses `targets` only if it can’t read that table, and for builds the table doesn’t contain at all.
- `problem` in `targets` is the number of an issue about a known problem on that model and build, or `0` without an issue. Since build 14, the app shows “Known problem” there, and without a report the tool does not count in the result. Problems from the developer’s own table appear in the app without any change here.
- `level` is `untested` or `experimental`. The app rejects the whole file if it contains any other word, except for the older `confirmed`.

## Protections

For each protection, the app says whether a way past it is documented. A person decides about every change:

- Evidence only comes from the developers’ own projects with public source code. This also applies to which chip has which protection. An announcement is not enough.
- Several independent people report that it works on real devices, or a well-known jailbreak uses it.
- It is clear which chips and iOS versions it covers.

Without evidence the state is `unverified`, and the app shows “Not verifiable”.

## Daily check

GitHub runs `tools/watch.py` twice a day, because it sometimes delays or skips a scheduled run. It never approves anything. It can only

- **list a new tool** as not checked yet, without a link,
- **remove a tool** if its project is gone, was replaced or belongs to another account. Its address moves to `blockedLinks`, and the app no longer links it anywhere,
- **remove a tool that is not checked yet** if its issue was closed,
- **open an issue** if
  - it finds a new tool, or a pending tool is ready for review,
  - a listed tool has a newer version than the checked one, but only once for each checked version,
  - the files of a checked version were replaced, added or deleted,
  - the README of a listed tool names other iOS versions,
  - a project claims at the top of its README to get past a protection, or into the kernel of a newer iOS version,
  - the evidence for a protection changed, meaning the sentences about protections in the README or release notes of a linked project,
  - AppleDB links a domain that has not been checked.

The owner of this repository is assigned to every issue and gets a notification from GitHub. If GitHub does not answer clearly, nothing changes and the run is marked as failed.

- **Reject a new tool, or ignore any other finding, for good:** close its issue.
- **Approve a new tool:** check it, then enter the text, the iOS versions, the chips and `checked` in `status.json` and remove `"pending": true`.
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
- Evidence and reports may only come from `github.com`. Otherwise the app rejects the whole file and keeps the last valid version.

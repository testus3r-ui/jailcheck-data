# JailCheck status data

`status.json` contains the curated assessments used by the JailCheck app. The app loads it when opened and during background checks.

This repository contains only text and links: no exploits, no jailbreak software and no IPAs. JailCheck is not affiliated with Apple or with any of the linked projects.

## What is listed

- **Protections** (`entries`): what is documented about kernel, PAC, PPL, SPTM and MIE for a given iOS version.
- **Tweak tools** (`tweakTools`): tools that work without a full jailbreak. A tool is only listed if its source code is public, its developer has a track record, and the developer states the supported versions.
- **Checked websites** (`trustedHosts`): the app does not open links to any other domain found in AppleDB.

Being listed is not a security guarantee. The tools have not been audited. Supported versions are the developers’ own statements.

## Editing

1. Open and edit `status.json`.
2. Set `updated` to today’s date (`YYYY-MM-DD`). The app ignores a file that is older than the one it ships with.
3. Commit. It can take a few minutes until the app sees the change.

## Rules

- Every text is available in German (`de`) and English (`en`).
- `state` is `documented`, `partial` or `unverified`. Without evidence it is always `unverified`.
- Evidence may only come from `apple.com` or `github.com`. Otherwise the app rejects the whole file and keeps the last valid version.

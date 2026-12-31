# JailCheck

JailCheck shows whether a public jailbreak is known for an iPhone or iPad.

**Website: https://testus3r-ui.github.io/jailcheck-data/**

This repository contains the website and the status data used by the website and the JailCheck app. It contains only text, links and public lists: no exploits, no jailbreak software and no IPAs. JailCheck is not affiliated with Apple or with any of the linked projects.

## Website

Plain HTML, CSS and JavaScript. No build step, no external libraries, no cookies, no tracking. Visitors select their device and version once. The browser then loads the complete lists and compares them itself. The device and build are not sent anywhere.

| File | Purpose |
| --- | --- |
| `index.html`, `style.css` | Page frame, colours and layout |
| `texts.js` | English and German texts, light and dark appearance |
| `icons.js` | Symbols |
| `logic.js` | Rules for the assessment, the same as in the app |
| `app.js` | Loading, storage and pages |
| `status.json` | Status data, see below |
| `data/` | Copies of the public lists. Used first and whenever a source is down |
| `impressum.txt` | Optional legal notice. The page appears once the file contains text |
| `tools/update_data.py` | Refreshes the copies in `data/` |

- **Preview:** run `python3 -m http.server` in this folder and open `http://localhost:8000`.
- **After changing a script or `style.css`:** raise the number after `?v=` in `index.html`, so that browsers load the new version.
- **A few times a year:** run `python3 tools/update_data.py`. Current data is loaded automatically, but fresh copies make the first visit faster.

### Data sources

- [AppleDB](https://appledb.dev) (MIT licence, see `data/AppleDB-LICENSE.txt`): devices, firmwares and jailbreaks.
- [National Vulnerability Database](https://nvd.nist.gov): kernel vulnerabilities closed by Apple. This product uses data from the NVD API but is not endorsed or certified by the NVD.
- The repositories linked in `status.json`: device tables published by the developers.

## Status data

`status.json` contains the curated assessments. The app loads it when opened and during background checks, the website on every visit. The file must stay in the top folder, because the app expects it there.

### What is listed

- **Protections** (`entries`): what is documented about kernel, PAC, PPL, SPTM and MIE for a given iOS version.
- **Tweak tools** (`tweakTools`): tools that work without a full jailbreak. A tool is only listed if its source code is public, its developer has a track record, and the developer states the supported versions.
- **Checked websites** (`trustedHosts`): app and website do not open links to any other domain found in AppleDB.

Being listed is not a security guarantee. The tools have not been audited. Supported versions are the developers’ own statements.

### Editing

1. Open and edit `status.json`.
2. Set `updated` to today’s date (`YYYY-MM-DD`). The app ignores a file that is older than the one it ships with.
3. Commit. It can take a few minutes until the app and the website show the change.

### Rules

- Every text is available in German (`de`) and English (`en`).
- `state` is `documented`, `partial` or `unverified`. Without evidence it is always `unverified`.
- Evidence may only come from `apple.com` or `github.com`. Otherwise the app and the website reject the whole file and keep the last valid version.

# JailCheck

JailCheck shows whether a public jailbreak is known for an iPhone or iPad.

**Website: https://testus3r-ui.github.io/jailcheck-data/**

This repository contains the website and the status data used by the website and the JailCheck app. It contains only text, links and public lists: no exploits, no jailbreak software and no IPAs. JailCheck is not affiliated with Apple or with any of the linked projects.

## Website

Plain HTML, CSS and JavaScript. No build step, no external libraries, no cookies, no tracking. Visitors pick their device, drag a slider across its versions and see the result change at once. The browser loads the complete lists and compares them itself. The device and build are not sent anywhere.

| File | Purpose |
| --- | --- |
| `index.html`, `style.css` | Page frame, colours and layout |
| `texts.js` | English and German texts, light and dark appearance |
| `icons.js` | Symbols and the drawn devices |
| `logic.js` | Rules for the assessment, the same as in the app |
| `app.js` | Loading, storage and pages |
| `status.json` | Status data, see below |
| `data/` | Copies of the public lists. Used first and whenever a source is down |
| `impressum.txt` | Optional legal notice. The page appears once the file contains text |
| `tools/update_data.py` | Refreshes the copies in `data/` |

- **Preview:** run `python3 -m http.server` in this folder and open `http://localhost:8000`.
- **After changing a script or `style.css`:** raise the number after `?v=` in `index.html`, so that browsers load the new version.
- **A few times a year:** run `python3 tools/update_data.py`. Current data is loaded automatically, but fresh copies make the first visit faster.

### Design

- **Colour is the answer.** The top of the page takes the colour of the result, and every chart uses the same colours: green for jailbreakable, blue for tweaks, light blue for tweaks without confirmation, yellow for in development, red for not jailbreakable.
- **The colours are checked.** The smallest difference between two of them (ΔE in OKLab × 100) is 17.7 with normal vision, 9.3 with red-green blindness and 8.1 with blue-yellow blindness. Text on them has a contrast of at least 7:1, the labels on the drawn devices at least 5:1. Each result also has a word and a symbol, so colour is never the only hint. Check again after changing a colour in `style.css`.
- **Fonts** are the ones already installed on the device. Nothing is loaded from other servers.
- **Symbols and devices** are drawn in `icons.js`. Please do not add SF Symbols or the Apple logo.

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

#!/usr/bin/env python3
"""Refreshes the offline copies in data/.

The website loads current data by itself. These files are only the starting point and the
fallback when a source is down, so running this a few times a year is enough:

    python3 tools/update_data.py

Sources: AppleDB (MIT licence) and the NVD API of the US National Institute of Standards and Technology.
"""
import json, pathlib, re, time, urllib.parse, urllib.request

OUT = pathlib.Path(__file__).resolve().parent.parent / "data"
APPLEDB = "https://api.appledb.dev/"
NVD = "https://services.nvd.nist.gov/rest/json/cves/2.0?"
MAJORS = range(14, 41)
NOW = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def fetch(url, tries=4):
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
            with urllib.request.urlopen(request, timeout=90) as response:
                return json.load(response)
        except Exception as error:
            if attempt == tries - 1:
                raise
            print("  retry after", error)
            time.sleep(12)


def write(name, content):
    text = json.dumps({"fetchedAt": NOW, **content}, ensure_ascii=False, separators=(",", ":"))
    (OUT / name).write_text(text, encoding="utf-8")
    print(f"{name}: {len(text.encode()) // 1024} KB")


def pick(row, keys):
    return {k: row[k] for k in keys if row.get(k) not in (None, False, "", [])}


def numbers(version):
    return [int(part) for part in version.split(".")]


def classify(text):
    """Same rules as the JailCheck app. None means: not a kernel issue."""
    text = text.lower()
    if "bypass" in text:
        if "pointer authentication" in text:
            return "pac"
        if "page table monitor" in text or "trusted execution monitor" in text or re.search(r"\b(sptm|txm)\b", text):
            return "sptm"
        if "page protection layer" in text or re.search(r"\bppl\b", text):
            return "ppl"
        if "memory integrity" in text or "memory tag" in text:
            return "mie"
        if "kernel" in text and ("protection" in text or "mitigation" in text):
            return "kernelProtection"
    writes = ("corrupt kernel memory", "write kernel memory", "kernel memory corruption", "code with kernel privileges")
    return "kernel" if any(phrase in text for phrase in writes) else None


def firmwares():
    rows = fetch(APPLEDB + "ios/iOS/main.json")
    devices, sets, items, other, notes = {}, {}, [], [], {}
    for row in rows:
        version, released = row["version"], row.get("released")
        # Simulator and SDK entries never run on a real device. Their keys are kept so the site does not ask for them again.
        if "Simulator" in version or "SDK" in version:
            other.append(row["key"])
            continue
        members = tuple(devices.setdefault(d, len(devices)) for d in row.get("deviceMap") or [])
        flags = (1 if row.get("beta") else 0) | (2 if row.get("rc") else 0) | (4 if row.get("internal") else 0)
        items.append([row["key"].split(";", 1)[1], row["osStr"], version, row["build"],
                      released if isinstance(released, str) else "", flags, sets.setdefault(members, len(sets))])
        # The link is plain text for most versions and grouped by device for a few.
        link = re.search(r"support\.apple\.com/(?:[a-z]{2}-[a-z]{2}/)?(?:kb/)?(\w+)", json.dumps(row.get("securityNotes")))
        if link and re.fullmatch(r"\d+(\.\d+)*", version):
            notes[version] = "https://support.apple.com/en-us/" + link[1]
    write("firmwares.json", {"devices": list(devices), "sets": list(sets), "items": items, "other": other, "notes": notes})
    return {row["version"] for row in rows if row["osStr"] in ("iOS", "iPadOS")}, notes


def advisories(released, notes):
    known = {}
    old = OUT / "cves.json"
    if old.exists():  # component names are not part of the NVD text, so keep the ones we already have
        known = {f["cve"]: f["component"] for a in json.loads(old.read_text("utf-8"))["payload"] for f in a["fixes"] if f.get("component")}
    found = {}
    majors = sorted({numbers(v)[0] for v in released if re.fullmatch(r"\d+(\.\d+)*", v)} & set(MAJORS))
    for major in majors:
        query = {"keywordSearch": f"iOS {major}", "resultsPerPage": 2000}
        data = fetch(NVD + urllib.parse.urlencode(query, quote_via=urllib.parse.quote) + "&keywordExactMatch")
        assert data["totalResults"] <= 2000, "more than one page"
        for item in data["vulnerabilities"]:
            cve = item["cve"]
            text = next((d["value"] for d in cve["descriptions"] if d["lang"] == "en"), "")
            if cve["sourceIdentifier"] != "product-security@apple.com" or "is fixed in" not in text:
                continue
            for version in set(re.findall(r"\biOS (\d+(?:\.\d+)*)", text)):
                version = version if "." in version else version + ".0"
                if numbers(version)[0] != major:
                    continue
                fixes, kind = found.setdefault(version, {}), classify(text)
                if kind:
                    fixes[cve["id"]] = {"cve": cve["id"], **({"component": known[cve["id"]]} if cve["id"] in known else {}), "kind": kind}
        print(f"  iOS {major}: {data['totalResults']} CVE records")
        time.sleep(6.5)  # NVD allows five requests in 30 seconds
    payload = [{"version": v, "url": notes.get(v, ""), "fixes": sorted(found[v].values(), key=lambda f: numbers(f["cve"][4:].replace("-", ".")))}
               for v in sorted(found, key=numbers)]
    write("cves.json", {"payload": payload})


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    fields = ("name", "identifier", "soc", "type", "released", "key", "internal")
    write("devices.json", {"payload": [pick(d, fields) for d in fetch(APPLEDB + "device/main.json") if d.get("identifier")]})
    write("jailbreaks.json", {"payload": fetch(APPLEDB + "jailbreak/main.json")})
    # A spare copy: the site uses it if status.json is ever saved with a mistake.
    status = (OUT.parent / "status.json").read_text("utf-8")
    json.loads(status)
    (OUT / "status.json").write_text(status, "utf-8")
    advisories(*firmwares())

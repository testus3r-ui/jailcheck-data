#!/usr/bin/env python3
"""Checks every day whether the listed tools are still the same projects, and looks for new ones and new versions.
Also looks for projects that claim to get past a protection, and for changed evidence about protections.

Runs on GitHub, see .github/workflows/watch.yml. It never adds or approves anything. It can only
  - remove a tool whose project disappeared or now belongs to another account,
  - open an issue when a person should have a look.

To see what it would do, without changing anything:

    python3 tools/watch.py --dry-run
"""
import base64, datetime, hashlib, json, os, pathlib, re, subprocess, sys, time
import urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
API = "https://api.github.com/"
APPLEDB = "https://api.appledb.dev/jailbreak/main.json"
BOT = "github-actions[bot]"

# A new tool is only reported if all of this applies.
MIN_STARS = 100
MIN_FOLLOWERS = 100
MIN_AGE = 30               # days since the project and its first download were published
MIN_ACCOUNT_AGE = 2 * 365  # days since the developer joined GitHub
DOWNLOADS = (".ipa", ".tipa", ".dmg", ".exe", ".pkg", ".zip")
# Ways to change the system without a full jailbreak. The README has to name two of them.
METHODS = ("respring", "springboard", "mobilegestalt", "sandbox escape", "kernel exploit", "kernel r/w", "krw",
           "darksword", "terminus", "worse_query", "bad_query", "airlift", "airtraffic", "sparserestore",
           "bookrestore", "bad_recovery")
SEARCHES = ("respring", '"sandbox escape" ios', '"kernel exploit" ios', "mobilegestalt", "trollstore ios",
            "springboard ios", '"no jailbreak" ios')
MAX_NEW = 5                # reports of each kind per run, so that nobody is flooded

# Protections, and how a text names them. Abbreviations only count in capitals.
PROTECTIONS = {
    "PAC": r"\bPAC\b|(?i:pointer authentication)",
    "PPL": r"\bPPL\b|(?i:page protection layer)",
    "SPTM": r"\bSPTM\b|(?i:secure page table monitor)",
    "TXM": r"\bTXM\b|(?i:trusted execution monitor)",
    "MIE": r"\b(?:MIE|E?MTE)\b|(?i:memory integrity enforcement|memory tag)",
}
# A project that claims to get past one of them is reported at once, because that may change what the app says.
# The claim has to be at the top, in a sentence without a "not", and about Apple devices.
MIN_STARS_BYPASS = 50
TOP = 1000                 # characters of the description and the README
BYPASS = r"(?i)\bbypass"
KERNEL = r"(?i)\bkexploit\b|\bkrw\b|\bkernel[- ](?:exploit|r/?w|read)"
NOT = r"(?i)\b(?:no|not|never|without|lacks?|needs?|missing)\b|n['’]t\b"
APPLE = r"(?i:\b(?:ios|ipados|iphone|ipad|xnu|arm64e)\b)|\b[AM]\d{1,2}\b"
BYPASS_SEARCHES = ("sptm bypass", "txm bypass", "ppl bypass ios", "pac bypass ios", "mie bypass ios",
                   "kernel exploit ios", '"kernel r/w" ios', "krw ios")

NAME = re.compile(r"[A-Za-z0-9-]+/[A-Za-z0-9._-]+")
HOST = re.compile(r"[a-z0-9-]+(\.[a-z0-9-]+)+")


class Unclear(Exception):
    """A source gave no clear answer. Nothing may be changed because of that."""


class GitHub:
    def __init__(self, repository, token=None, open=urllib.request.urlopen, wait=time.sleep):
        self.repository, self.token, self.open, self.wait = repository, token, open, wait

    def request(self, url, body=None):
        headers = {"User-Agent": "jailcheck-watch", "Accept": "application/json"}
        if url.startswith(API):
            headers["Accept"] = "application/vnd.github+json"
            if self.token:
                headers["Authorization"] = "Bearer " + self.token
        data = None
        if body is not None:
            headers["Content-Type"], data = "application/json", json.dumps(body).encode()
        with self.open(urllib.request.Request(url, data, headers), timeout=30) as response:
            return json.loads(response.read() or b"null")

    def get(self, url):
        """The answer, or None if the server clearly says that there is nothing (any more)."""
        url, reason = urllib.parse.urljoin(API, url), None
        for pause in (0, 5, 20, 60):
            self.wait(pause)
            try:
                return self.request(url)
            except urllib.error.HTTPError as error:
                text = error.read().decode("utf-8", "replace").lower()
                if error.code in (404, 410, 451) or error.code == 403 and "access blocked" in text:
                    return None
                reason = f"HTTP {error.code}"
                if (error.headers.get("x-ratelimit-remaining") == "0"
                        and int(error.headers.get("x-ratelimit-reset", 0)) > time.time() + 90):
                    reason = "too many requests, try again in an hour"
                    break  # waiting here would take too long
            except (OSError, ValueError) as error:
                reason = error
        raise Unclear(f"{url}: {reason}")

    def project(self, name):
        """The project, or None if it is certainly gone: three times nothing while another project answers."""
        for pause in (0, 30, 90):
            self.wait(pause)
            project = self.get("repos/" + name)
            if project:
                return project
        if not self.get("repos/actions/checkout"):
            raise Unclear("GitHub currently finds no projects at all")
        return None

    def readme(self, name):
        answer = self.get(f"repos/{name}/readme") or {}
        return base64.b64decode(answer.get("content") or "").decode("utf-8", "replace")

    def reported(self):
        """Keys of everything that already has an issue, open or closed. Only the bot's own issues count."""
        keys, page = set(), 1
        while True:
            issues = self.get(f"repos/{self.repository}/issues?state=all&per_page=100&page={page}")
            if issues is None:
                raise Unclear("Issues are switched off in the settings of this repository")
            for issue in issues:
                if issue["user"]["login"] == BOT:
                    keys.update(re.findall(r"<!-- watch:(\S+) -->", issue.get("body") or ""))
            if len(issues) < 100:
                return keys
            page += 1

    def report(self, report):
        """Opens an issue. The owner is assigned, because nobody else would be notified."""
        print("Report:", report["title"])
        self.wait(2)  # GitHub asks for a pause between writing requests
        body = f"{report['body']}\n\n<!-- watch:{report['key']} -->"
        self.request(f"{API}repos/{self.repository}/issues",
                     {"title": report["title"], "body": body, "assignees": [self.repository.split("/")[0]]})


# Reading

def name_of(url):
    """"owner/name" of a GitHub address, otherwise None."""
    parts = urllib.parse.urlsplit(url)
    name = "/".join(parts.path.strip("/").split("/")[:2])
    return name if parts.hostname == "github.com" and NAME.fullmatch(name) else None


def same(first, second):
    return (first or "").lower() == (second or "").lower()


def age(date, today):
    return (today - datetime.date.fromisoformat(date[:10])).days


def numbers(version):
    return [int(part) for part in version.split(".")]


def ios_versions(text):
    """Version numbers in lines that mention iOS or iPadOS, lowest first."""
    lines = [line for line in text.splitlines() if re.search(r"(?i)\bi(?:pad)?os\b", line)]
    found = set(re.findall(r"(?<![\d.])((?:1[4-9]|[23]\d)\.\d{1,2}(?:\.\d{1,2})?)(?![\d.]*\d)", "\n".join(lines)))
    return sorted(found, key=numbers)


def mark(words):
    """A short fingerprint. Capitals, punctuation and Markdown make no difference."""
    return hashlib.sha256(" ".join(re.findall(r"\w+(?:\.\w+)*", words.lower())).encode()).hexdigest()[:12]


def sentences(text):
    """Sentences, list items and table cells without Markdown signs. Wrapped lines stay together."""
    text = re.sub(r"(?m)^[ \t]*>+", "", text)
    parts = re.split(r"(?<=[.!?])[*_`]*\s+|\n\s*\n|\n\s*(?=[-+*#|]|\d+[.)])|\|", text)
    return list(filter(None, (" ".join(re.sub(r"[*_`#>]", "", part).split()) for part in parts)))


def named(sentence):
    return [name for name, words in PROTECTIONS.items() if re.search(words, sentence)]


def statements(text):
    """Fingerprint of every sentence about a protection, and which one it is about."""
    return {mark(sentence): ", ".join(named(sentence)) for sentence in sentences(text) if named(sentence)}


def claims(text):
    """What a text says it gets past."""
    found = set()
    for sentence in sentences(text):
        if not re.search(NOT, sentence):
            found.update(named(sentence) if re.search(BYPASS, sentence) else [])
            found.update(["Kernel"] if re.search(KERNEL, sentence) else [])
    return sorted(found)


def files_of(release):
    """Fingerprint of every file. Old uploads have no checksum, but a replaced file always gets a new number."""
    return {file["name"]: file.get("digest") or f"id:{file['id']}" for file in release["assets"]}


def watched(status):
    """Names of all linked projects: tools first, then sources. Blocked ones are done."""
    urls = [tool["url"] for tool in status["tweakTools"]]
    urls += [source["url"] for entry in status["entries"] for source in entry["sources"]]
    blocked = {name_of(url).lower() for url in status.get("blockedLinks", [])}
    names = {}
    for name in filter(None, map(name_of, urls)):
        if name.lower() not in blocked:
            names.setdefault(name.lower(), name)
    return list(names.values())


def proofs(status):
    """Links to projects that the app names as evidence for a protection."""
    urls = {}
    for entry in status["entries"]:
        used = {source for layer in entry.get("layers", []) for source in layer["sources"]}
        urls.update({source["url"]: None for source in entry["sources"]
                     if source.get("id") in used and name_of(source["url"])})
    return list(urls)


# Judging

def assess(github, project, today):
    """Facts for the report, or None as soon as one of the rules at the top is not met."""
    name, licence = project["full_name"], (project.get("license") or {}).get("spdx_id")
    if (not NAME.fullmatch(name) or project["fork"] or project["archived"] or licence in (None, "NOASSERTION")
            or project["stargazers_count"] < MIN_STARS or age(project["created_at"], today) < MIN_AGE):
        return None
    text = github.readme(name)
    versions, methods = ios_versions(text), [word for word in METHODS if word in text.lower()]
    if not versions or len(methods) < 2:
        return None
    downloads = {}
    for release in github.get(f"repos/{name}/releases?per_page=100") or []:
        kinds = {end for end in DOWNLOADS for asset in release["assets"] if asset["name"].lower().endswith(end)}
        if kinds and not release["draft"]:
            downloads[release["published_at"]] = kinds
    if not downloads or age(min(downloads), today) < MIN_AGE:
        return None
    owner = github.get("users/" + project["owner"]["login"])
    if not owner or owner["followers"] < MIN_FOLLOWERS or age(owner["created_at"], today) < MIN_ACCOUNT_AGE:
        return None
    return {
        "Stars": project["stargazers_count"],
        "Licence": licence,
        "Project since": project["created_at"][:10],
        "First download": min(downloads)[:10],
        "Files in the latest release": ", ".join(sorted(downloads[max(downloads)])),
        "Developer": f"on GitHub since {owner['created_at'][:10]}, {owner['followers']} followers",
        "iOS versions in the README": f"{versions[0]} to {versions[-1]}",
        "Methods in the README": ", ".join(methods),
    }


def assess_bypass(github, project, oldest, newest):
    """Facts for the report, or None if there is no such claim for iOS versions that matter to the app."""
    name = project["full_name"]
    if not NAME.fullmatch(name) or project["fork"] or project["stargazers_count"] < MIN_STARS_BYPASS:
        return None
    readme = github.readme(name)
    if not readme.strip():
        return None  # an empty project is only an announcement
    text = f"{project.get('description') or ''}\n\n{readme}"
    found, versions = claims(text[:TOP]), ios_versions(text[:TOP]) or ios_versions(text)
    if not found or not re.search(APPLE, text[:TOP]) or versions and numbers(versions[-1]) < numbers(oldest):
        return None
    if found == ["Kernel"] and not (versions and numbers(versions[-1]) > numbers(newest)):
        return None  # the app already knows a way into the kernel of these versions
    owner = github.get("users/" + project["owner"]["login"]) or {"created_at": "unknown", "followers": "unknown"}
    return {
        "Claims to get past": ", ".join(found),
        "Stars": project["stargazers_count"],
        "Project since": project["created_at"][:10],
        "Developer": f"on GitHub since {owner['created_at'][:10]}, {owner['followers']} followers",
        "iOS versions in the README": f"{versions[0]} to {versions[-1]}" if versions else "none",
    }


# Reports. They contain only names, numbers and dates, never texts written by other people.

TODO = """Before it gets a link in the app, a person has to check:

- Several independent people report that it works on real devices.
- Apple has not closed the hole in the versions it names.
- The downloads belong to the public source code, and nothing in them is unexplained."""

TODO_BYPASS = """Before the app says anything else about a protection, a person has to check:

- The source code is public and complete. An announcement is not enough.
- Several independent people report that it works on real devices, or a well-known jailbreak uses it.
- It is clear which chips and iOS versions it covers."""


def table(facts):
    return "| Check | Result |\n| --- | --- |\n" + "\n".join(f"| {key} | {value} |" for key, value in facts.items())


def plain(word):
    """A name given by somebody else, but only if it cannot contain a message or a link."""
    return f"`{word}`" if re.fullmatch(r"[\w.+-]{1,60}", word, re.ASCII) else "(unusual name)"


def new_tool(name, facts):
    return {"key": f"new:{name}", "title": f"New tool: {name}", "body": f"`{name}` passed the automatic checks. "
            f"It is **not** in the app and this is not a recommendation.\n\n{table(facts)}\n\n{TODO}\n\n"
            "Close this issue to ignore the tool for good."}


def ready_tool(name, facts):
    return {"key": f"ready:{name}", "title": f"Ready for review: {name}", "body": f"The app lists `{name}` as new and "
            f"without a link. It now meets the automatic rules.\n\n{table(facts)}\n\n{TODO}\n\n"
            "If everything is fine, add `checked` and remove `\"pending\": true` in `status.json`."}


def removed_project(name):
    return {"key": f"gone:{name}", "title": f"Removed: {name}", "body": f"`{name}` disappeared from GitHub or belongs to "
            "someone else now. The commit that removed it names the reason. The app no longer lists or links it.\n\n"
            "To bring it back, check the project again, then delete its address from `blockedLinks` in `status.json` "
            "and restore the tool there."}


def renamed_project(name, now):
    return {"key": f"renamed:{now}", "title": f"Renamed: {name}", "body": f"`{name}` is now called `{now}`. "
            "It is the same project by the same owner and the link still works. Please change the address in `status.json`."}


def changed_versions(name, old, new):
    lines = [f"- {title}: {', '.join(numbers)}" for title, numbers in (
        ("New", [version for version in new if version not in old]),
        ("No longer named", [version for version in old if version not in new])) if numbers]
    return {"key": f"versions:{name}:{mark(' '.join(new))}", "title": f"iOS versions changed: {name}",
            "body": f"The README of `{name}` names different iOS versions than before.\n\n" + "\n".join(lines)
            + "\n\nIf the supported versions changed, update the tool in `status.json`."}


def new_version(name, known, release):
    return {"key": f"release:{name}:{known['version']}", "title": f"New version: {name}", "body": f"The app says which "
            f"version of `{name}` was checked. There is a newer one now.\n\n"
            + table({"Checked": f"{plain(known['version'])} on {known['date']}", "Newest": plain(release["tag_name"]),
                     "Published": release["published_at"][:10], "Files": ", ".join(map(plain, sorted(files_of(release))))})
            + "\n\n**Nothing was changed** in the app. Look at the source code of the new version, then update `checked` in "
            "`status.json`. Until then, no other new version of this tool is reported."}


def changed_files(name, known, files):
    before = known["files"]
    lines = [f"- {title}: {', '.join(map(plain, sorted(found)))}" for title, found in (
        ("Replaced", [file for file in files if file in before and files[file] != before[file]]),
        ("Added", files.keys() - before), ("Gone", before.keys() - files)) if found]
    now = mark(" ".join(sorted(map(" ".join, files.items()))))
    return {"key": f"files:{name}:{known['version']}:{now}", "title": f"Files changed: {name}",
            "body": f"**Please look at this soon.** The files of `{name}`, version {plain(known['version'])}, are no longer the "
            "ones that were checked.\n\n" + "\n".join(lines) + "\n\nDevelopers sometimes replace a broken file. It can also mean "
            "that somebody else got into the account. **Nothing was changed** in the app.\n\nIf everything is fine, update "
            "`checked` in `status.json`. Otherwise add `\"pending\": true` to the tool there, and the app no longer links it."}


def new_bypass(name, facts):
    return {"key": f"bypass:{name}", "title": f"Possible bypass: {name}", "body": f"`{name}` claims to get past a "
            f"protection or into the kernel. This is only a claim. **Nothing was changed** in the app.\n\n{table(facts)}\n\n"
            f"{TODO_BYPASS}\n\nIf everything is fine, update `entries` in `status.json`. "
            "Close this issue to ignore the project for good."}


def changed_evidence(name, old, new):
    lines = []
    for title, there, before in (("New statements about", new, old), ("No longer there, about", old, new)):
        about = {word for key, names in there.items() if key not in before for word in names.split(", ")}
        lines += [f"- {title}: {', '.join(sorted(about))}"] if about else []
    return {"key": f"evidence:{name}:{mark(' '.join(sorted(new)))}", "title": f"Evidence changed: {name}",
            "body": f"The app names `{name}` as evidence for a protection. It now says something else about protections.\n\n"
            + "\n".join(lines)
            + "\n\nPlease read it again. If the evidence no longer fits, update `layers` in `status.json`."}


def new_host(host):
    return {"key": f"host:{host}", "title": f"New website in AppleDB: {host}", "body": f"AppleDB links a jailbreak to "
            f"`{host}`. The app shows the jailbreak, but not the link, until the address has been checked and added to "
            "`trustedHosts` in `status.json`.\n\nClose this issue to leave it without a link."}


# The daily run

class Watch:
    def __init__(self, github, status, state, today, save):
        self.github, self.status, self.state, self.today, self.save = github, status, state, today, save
        self.projects, self.problems, self.seen = {}, [], set()

    def run(self):
        """Removing comes first and does not depend on the rest. Returns what could not be checked."""
        before = json.dumps(self.state)
        for name, reason in self.gone():
            self.remove(name)
            self.save(f"Remove {name}: {reason}")
        self.seen = set(self.state["ignored"]) | self.github.reported()
        for reports in (self.listed, self.releases, self.evidence, self.websites, self.new, self.bypasses):
            try:
                for report in reports():
                    if report["key"] not in self.seen:
                        self.github.report(report)
                        self.seen.add(report["key"])
            except Unclear as problem:
                self.problems.append(str(problem))
        # GitHub stops scheduled workflows after 60 days without a commit.
        if json.dumps(self.state) != before or age(self.state["saved"], self.today) >= 30:
            self.state["saved"] = self.today.isoformat()
            self.save("Update the state of the daily check")
        return self.problems

    def gone(self):
        """Compares every linked project with the approved one."""
        for name in watched(self.status):
            known = self.state["projects"].get(name)
            try:
                project = self.github.project(name)
            except Unclear as problem:
                self.problems.append(str(problem))
                continue
            if project is None:
                yield name, "no longer exists"
            elif known and project["id"] != known["id"]:
                yield name, "is a different project with the same name"
            elif known and project["owner"]["id"] != known["owner"]:
                yield name, "belongs to another account"
            else:
                self.projects[name] = project
                if not known:
                    self.state["projects"][name] = {"id": project["id"], "owner": project["owner"]["id"]}

    def remove(self, name):
        """Takes the tool off the list and blocks its address, which may also be linked as a source."""
        status = self.status
        status["tweakTools"] = [tool for tool in status["tweakTools"] if not same(name_of(tool["url"]), name)]
        for entry in status["entries"]:
            if same(name_of(entry["sources"][0]["url"]), name):
                entry.pop("tableURL", None)  # the app would keep reading the device table from there
        status.setdefault("blockedLinks", []).append("https://github.com/" + name)
        status["updated"] = max(status["updated"], self.today.isoformat())
        self.state["projects"].pop(name, None)

    def listed(self):
        for url in self.status.get("blockedLinks", []):
            yield removed_project(name_of(url))
        for name, project in self.projects.items():
            if not same(project["full_name"], name) and NAME.fullmatch(project["full_name"]):
                yield renamed_project(name, project["full_name"])
        for tool in self.status["tweakTools"]:
            name = name_of(tool["url"])
            if name not in self.projects:
                continue
            if tool.get("pending"):
                facts = assess(self.github, self.projects[name], self.today)
                if facts:
                    yield ready_tool(name, facts)
            elif "matrixURL" not in tool:  # otherwise the app reads the versions itself
                known, versions = self.state["projects"][name], ios_versions(self.github.readme(name))
                if versions != known.setdefault("versions", versions):
                    yield changed_versions(name, known["versions"], versions)
                    known["versions"] = versions  # only reached once the report exists

    def releases(self):
        """Checked files that were replaced afterwards, and versions that are newer than the checked one."""
        checked = {name_of(tool["url"]): tool["checked"] for tool in self.status["tweakTools"] if tool.get("checked")}
        for name, known in checked.items():
            if name not in self.projects:
                continue
            release = self.github.get(f"repos/{name}/releases/tags/{urllib.parse.quote(known['version'], safe='')}")
            files = files_of(release) if release else {}
            if files != known["files"]:
                yield changed_files(name, known, files)
            since, test = (release["published_at"], release["prerelease"]) if release else (known["date"], True)
            newer = [other for other in self.github.get(f"repos/{name}/releases?per_page=100") or []
                     if other["assets"] and not other["draft"] and other["published_at"] > since
                     and other["prerelease"] <= test]  # no test versions after a finished one
            if newer:
                yield new_version(name, known, max(newer, key=lambda other: other["published_at"]))

    def evidence(self):
        """What the projects behind the protections say about them."""
        known, checked = self.state.setdefault("statements", {}), {name.lower() for name in self.projects}
        for url in proofs(self.status):
            name = name_of(url)
            if name.lower() not in checked:
                continue
            if "/releases" in url:
                notes = self.github.get(f"repos/{name}/releases?per_page=100") or []
                text = "\n\n".join(release["body"] or "" for release in notes if not release["draft"])
            else:
                text = self.github.readme(name)
            now = statements(text)
            if now != known.setdefault(url, now):
                yield changed_evidence(name, known[url], now)
                known[url] = now  # only reached once the report exists

    def websites(self):
        """Websites of jailbreaks in AppleDB that the app does not open yet."""
        hosts = set()
        for jailbreak in self.github.get(APPLEDB) or []:
            address = urllib.parse.urlsplit(((jailbreak.get("info") or {}).get("website") or {}).get("url") or "")
            if address.scheme == "https" and HOST.fullmatch(address.hostname or ""):
                hosts.add(address.hostname)
        yield from map(new_host, sorted(hosts - set(self.status["trustedHosts"]) - {"ios.cfw.guide"}))

    def new(self):
        yield from self.search(SEARCHES, MIN_STARS, "new", new_tool,
                               lambda project: assess(self.github, project, self.today))

    def bypasses(self):
        entries = [entry for entry in self.status["entries"] if entry.get("layers")]
        if entries:
            oldest = min((entry["minVersion"] for entry in entries), key=numbers)
            newest = max((entry["maxVersion"] for entry in entries), key=numbers)
            yield from self.search(BYPASS_SEARCHES, MIN_STARS_BYPASS, "bypass", new_bypass,
                                   lambda project: assess_bypass(self.github, project, oldest, newest))

    def search(self, searches, stars, kind, report, judge):
        """Reports about projects that are not linked yet, most stars first."""
        created, pushed = (self.today - datetime.timedelta(days) for days in (400, 120))
        rules = f"in:name,description,readme stars:>={stars} created:>{created} pushed:>{pushed}"
        found = {}
        for words in searches:
            query = urllib.parse.urlencode({"q": f"{words} {rules}", "sort": "stars", "per_page": 100})
            answer = self.github.get("search/repositories?" + query) or {"items": []}
            found.update({project["id"]: project for project in answer["items"]})
        for project in self.state["projects"].values():
            found.pop(project["id"], None)
        count = 0
        for project in sorted(found.values(), key=lambda project: -project["stargazers_count"]):
            if count < MAX_NEW and f"{kind}:{project['full_name']}" not in self.seen:
                facts = judge(project)
                if facts:
                    yield report(project["full_name"], facts)
                    count += 1


def commit(root, message):
    def git(*arguments, check=True):
        return subprocess.run(["git", *arguments], cwd=root, check=check).returncode == 0
    git("config", "user.name", BOT)
    git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com")
    git("add", "status.json", "tools/watch_state.json")
    if git("diff", "--cached", "--quiet", check=False):
        return
    git("commit", "--quiet", "-m", message)
    if not git("push", "--quiet", check=False):  # somebody else was faster
        git("pull", "--quiet", "--rebase")
        git("push", "--quiet")


def main():
    dry = "--dry-run" in sys.argv
    files = ROOT / "status.json", ROOT / "tools" / "watch_state.json"
    status, state = (json.loads(file.read_text(encoding="utf-8")) for file in files)
    github = GitHub(os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GITHUB_TOKEN"))

    def save(message):
        print("Save:", message)
        if dry:
            return
        for file, content in zip(files, (status, state)):
            file.write_text(json.dumps(content, ensure_ascii=False, indent=1), encoding="utf-8")
        commit(ROOT, message)

    if dry:
        github.reported = set
        github.report = lambda report: print(f"\n{report['title']}\n{report['body']}\n")
    try:
        problems = Watch(github, status, state, datetime.datetime.now(datetime.timezone.utc).date(), save).run()
    except Unclear as problem:
        problems = [str(problem)]
    if problems:
        sys.exit("Some things could not be checked. They stay as they are until the next run.\n" + "\n".join(problems))
    print("Done.")


if __name__ == "__main__":
    main()

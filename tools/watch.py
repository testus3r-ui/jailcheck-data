#!/usr/bin/env python3
"""Checks once a day whether the listed tools are still the same projects, and looks for new ones.

Runs on GitHub, see .github/workflows/watch.yml. It never adds a tool. It can only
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
MAX_NEW = 5                # reports of new tools per day, so that nobody is flooded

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


def ios_versions(text):
    """Version numbers in lines that mention iOS or iPadOS, lowest first."""
    lines = [line for line in text.splitlines() if re.search(r"(?i)\bi(?:pad)?os\b", line)]
    found = set(re.findall(r"(?<![\d.])((?:1[4-9]|[23]\d)\.\d{1,2}(?:\.\d{1,2})?)(?![\d.]*\d)", "\n".join(lines)))
    return sorted(found, key=lambda version: [int(part) for part in version.split(".")])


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


# Reports. They contain only names, numbers and dates, never texts written by other people.

TODO = """Before it gets a link in the app, a person has to check:

- Several independent people report that it works on real devices.
- Apple has not closed the hole in the versions it names.
- The downloads belong to the public source code, and nothing in them is unexplained."""


def table(facts):
    return "| Check | Result |\n| --- | --- |\n" + "\n".join(f"| {key} | {value} |" for key, value in facts.items())


def new_tool(name, facts):
    return {"key": f"new:{name}", "title": f"New tool: {name}", "body": f"`{name}` passed the automatic checks. "
            f"It is **not** in the app and this is not a recommendation.\n\n{table(facts)}\n\n{TODO}\n\n"
            "Close this issue to ignore the tool for good."}


def ready_tool(name, facts):
    return {"key": f"ready:{name}", "title": f"Ready for review: {name}", "body": f"The app lists `{name}` as new and "
            f"without a link. It now meets the automatic rules.\n\n{table(facts)}\n\n{TODO}\n\n"
            "If everything is fine, remove `\"pending\": true` in `status.json`."}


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
    mark = hashlib.sha256(" ".join(new).encode()).hexdigest()[:12]
    return {"key": f"versions:{name}:{mark}", "title": f"iOS versions changed: {name}",
            "body": f"The README of `{name}` names different iOS versions than before.\n\n" + "\n".join(lines)
            + "\n\nIf the supported versions changed, update the tool in `status.json`."}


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
        for reports in (self.listed, self.websites, self.new):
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

    def websites(self):
        """Websites of jailbreaks in AppleDB that the app does not open yet."""
        hosts = set()
        for jailbreak in self.github.get(APPLEDB) or []:
            address = urllib.parse.urlsplit(((jailbreak.get("info") or {}).get("website") or {}).get("url") or "")
            if address.scheme == "https" and HOST.fullmatch(address.hostname or ""):
                hosts.add(address.hostname)
        yield from map(new_host, sorted(hosts - set(self.status["trustedHosts"]) - {"ios.cfw.guide"}))

    def new(self):
        created, pushed = (self.today - datetime.timedelta(days) for days in (400, 120))
        rules = f"in:name,description,readme stars:>={MIN_STARS} created:>{created} pushed:>{pushed}"
        found = {}
        for words in SEARCHES:
            query = urllib.parse.urlencode({"q": f"{words} {rules}", "sort": "stars", "per_page": 100})
            answer = self.github.get("search/repositories?" + query) or {"items": []}
            found.update({project["id"]: project for project in answer["items"]})
        for project in self.state["projects"].values():
            found.pop(project["id"], None)
        count = 0
        for project in sorted(found.values(), key=lambda project: -project["stargazers_count"]):
            if count < MAX_NEW and "new:" + project["full_name"] not in self.seen:
                facts = assess(self.github, project, self.today)
                if facts:
                    yield new_tool(project["full_name"], facts)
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

"""Tests for watch.py with an imitated GitHub. Run: python3 -m unittest discover --start-directory tools --buffer"""
import base64, copy, datetime, io, json, pathlib, subprocess, tempfile, time, unittest, urllib.error
import watch

TODAY = datetime.date(2027, 1, 1)
SEARCH = "search/repositories"


def project(name, number, owner=10, **changes):
    return {"id": number, "full_name": name, "owner": {"id": owner, "login": name.split("/")[0]}, "fork": False,
            "archived": False, "license": {"spdx_id": "GPL-3.0"}, "language": "Swift", "stargazers_count": 500,
            "created_at": "2026-10-01T00:00:00Z", **changes}


def readme(text):
    return {"content": base64.encodebytes(text.encode()).decode()}


def releases(*files, date="2026-11-01T00:00:00Z", draft=False, text=None):
    return [{"published_at": date, "draft": draft, "body": text, "assets": [{"name": file} for file in files]}]


def release(tag, *files, date="2026-11-01T00:00:00Z", **changes):
    return {"tag_name": tag, "published_at": date, "draft": False, "prerelease": False, "body": None,
            "assets": [{"name": file, "id": 5, "digest": "sha256:" + tag} for file in files], **changes}


OWNER = {"created_at": "2020-01-01T00:00:00Z", "followers": 900}
EXPLOIT, NOTES = "https://github.com/team/Exploit", "https://github.com/dev/alpha/releases/tag/1"
GOOD = "A toolbox with respring and a sandbox escape.\nSupports iOS 26.0 - 27.3.1"


class Server:
    """Answers with JSON or with an HTTP error code. A list of answers is used up one after the other."""
    def __init__(self, **changes):
        self.sent, self.asked = [], []
        self.answers = {
            "repos/actions/checkout": project("actions/checkout", 9), "repos/me/data/issues": [],
            "repos/dev/Alpha": project("dev/Alpha", 1), "repos/dev/Alpha/readme": readme("iOS 17.0 - 26.1"),
            "repos/dev/Beta": project("dev/Beta", 2), "repos/dev/Beta/readme": readme(GOOD),
            "repos/dev/Beta/releases": releases("Beta.ipa"), "users/dev": OWNER,
            "repos/team/Exploit": project("team/Exploit", 3, 30), "repos/dev/alpha/releases": releases("Alpha.ipa"),
            "repos/team/Exploit/readme": readme("# Exploit\nFor iOS 27.0 - 27.2.1. MIE does not block it."),
            watch.APPLEDB: [], SEARCH: {"items": []}}
        self.answers.update({key.replace("__", "/"): value for key, value in changes.items()})

    def __call__(self, request, timeout):
        address = request.full_url.replace(watch.API, "").split("?")[0]
        if request.data is not None:
            self.sent.append((address, json.loads(request.data)))
        self.asked.append(address)
        answer = self.answers.get(address, 404)
        if isinstance(answer, tuple):
            answer, self.answers[address] = answer[0], answer[1:] or answer[:1]
        if isinstance(answer, Exception):
            raise answer
        if isinstance(answer, str):
            raise urllib.error.HTTPError(address, 403, "", {}, io.BytesIO(answer.encode()))
        if isinstance(answer, int):
            raise urllib.error.HTTPError(address, answer, "", {}, io.BytesIO(b"{}"))
        return io.BytesIO(json.dumps(answer).encode())


class Case(unittest.TestCase):
    def setUp(self):
        self.status = {"updated": "2026-12-30", "trustedHosts": ["github.com"],
                       "tweakTools": [{"id": "alpha", "name": "Alpha Plus", "url": "https://github.com/dev/Alpha"},
                                      {"id": "beta", "name": "Beta", "url": "https://github.com/dev/Beta"}],
                       "entries": [{"title": "Exploit", "tableURL": "https://raw.githubusercontent.com/team/Exploit/HEAD/readme.md", "sources": [
                           {"id": "exploit", "url": EXPLOIT}, {"id": "article", "url": "https://example.com/1"},
                           {"id": "alpha", "url": NOTES}], "minVersion": "27.0", "maxVersion": "27.2.1",
                           "layers": [{"sources": ["exploit", "article"]}, {"sources": ["alpha"]}]}]}
        known = lambda number, owner, *versions: {"id": number, "owner": owner, "versions": list(versions)}
        self.state = {"saved": "2026-12-31", "ignored": [], "statements": {
            EXPLOIT: {watch.mark("MIE does not block it"): "MIE"}, NOTES: {}}, "projects": {
            "dev/Alpha": known(1, 10, "17.0", "26.1"), "dev/Beta": known(2, 10, "26.0", "27.3.1"), "team/Exploit": known(3, 30)}}
        self.saves = []

    def run_check(self, server, today=TODAY):
        self.server = server
        github = watch.GitHub("me/data", "token", server, lambda seconds: None)

        def save(message):
            self.saves.append((message, copy.deepcopy(self.status), copy.deepcopy(self.state), len(self.issues)))
        return watch.Watch(github, self.status, self.state, today, save).run()

    @property
    def issues(self):
        return [body["title"] for address, body in self.server.sent if address == "repos/me/data/issues"]

    @property
    def tools(self):
        return [tool["id"] for tool in self.status["tweakTools"]]

    def assertUntouched(self, updated="2026-12-30"):
        self.assertEqual(self.tools, ["alpha", "beta"])
        self.assertNotIn("blockedLinks", self.status)
        self.assertEqual(self.status["updated"], updated)


class Listed(Case):
    def test_quiet_day(self):
        self.assertEqual(self.run_check(Server()), [])
        self.assertUntouched()
        self.assertEqual((self.issues, self.saves), ([], []))

    def test_removes_what_is_gone_or_changed_hands(self):
        for reason, answer in {
            "no longer exists": 404, "no longer exists ": 451, " no longer exists": "Repository access blocked",
            "is a different project": project("dev/Alpha", 77), "belongs to another account": project("dev/Alpha", 1, 66),
            "belongs to another account ": project("stranger/Alpha", 1, 66),
        }.items():
            with self.subTest(reason):
                self.setUp()
                self.assertEqual(self.run_check(Server(repos__dev__Alpha=answer)), [])
                self.assertEqual(self.tools, ["beta"])
                self.assertEqual(self.status["blockedLinks"], ["https://github.com/dev/Alpha"])
                self.assertEqual(self.status["updated"], "2027-01-01")
                self.assertEqual(self.issues, ["Removed: dev/Alpha"])
                message, status, _, issues = self.saves[0]
                self.assertIn(reason.strip(), message)
                self.assertEqual((len(status["tweakTools"]), issues), (1, 0), "saved before anything else")

    def test_temporary_trouble_changes_nothing(self):
        good = project("dev/Alpha", 1)
        for answer in (500, 502, 429, "API rate limit exceeded", "You have exceeded a secondary rate limit", TimeoutError("slow"),
                       urllib.error.URLError("no network"), ConnectionResetError()):
            with self.subTest(str(answer)):
                self.setUp()
                self.assertEqual(len(self.run_check(Server(repos__dev__Alpha=answer))), 1)
                self.assertUntouched()
                self.setUp()
                self.assertEqual(self.run_check(Server(repos__dev__Alpha=(answer, answer, good))), [])
                self.assertUntouched()
        self.setUp()
        self.assertEqual(self.run_check(Server(repos__dev__Alpha=(404, 404, good))), [])
        self.assertUntouched()
        self.setUp()
        everything = Server(repos__dev__Alpha=404, repos__dev__Beta=404, repos__team__Exploit=404, repos__actions__checkout=404)
        self.assertEqual(len(self.run_check(everything)), 3)
        self.assertUntouched()

    def test_used_up_quota_is_not_waited_for(self):
        for minutes, asked in ((40, 1), (1, 4)):
            with self.subTest(minutes):
                server, pauses = Server(), []
                limits = {"x-ratelimit-remaining": "0", "x-ratelimit-reset": str(int(time.time()) + minutes * 60)}
                server.answers["repos/dev/Alpha"] = urllib.error.HTTPError("", 403, "", limits, io.BytesIO(b"rate limit"))
                with self.assertRaises(watch.Unclear):
                    watch.GitHub("me/data", None, server, pauses.append).get("repos/dev/Alpha")
                self.assertEqual(len(server.asked), asked)

    def test_one_failure_does_not_protect_another_project(self):
        self.assertEqual(len(self.run_check(Server(repos__dev__Alpha=500, repos__dev__Beta=project("dev/Beta", 2, 66)))), 1)
        self.assertEqual(self.tools, ["alpha"])

    def test_source_is_blocked_and_its_table_is_no_longer_read(self):
        self.run_check(Server(repos__team__Exploit=project("team/Exploit", 55, 30)))
        self.assertEqual(self.tools, ["alpha", "beta"])
        self.assertEqual(self.status["blockedLinks"], ["https://github.com/team/Exploit"])
        self.assertNotIn("tableURL", self.status["entries"][0])
        self.assertEqual(len(self.status["entries"][0]["sources"]), 3, "the app needs all sources to accept the file")

    def test_removal_is_reported_later_if_that_failed(self):
        server = Server(repos__dev__Alpha=404)
        server.answers["repos/me/data/issues"] = 500
        with self.assertRaises(watch.Unclear):
            self.run_check(server)
        self.assertEqual((self.tools, len(self.saves)), (["beta"], 1))
        self.run_check(Server(repos__dev__Alpha=404))
        self.assertEqual(self.issues, ["Removed: dev/Alpha"])

    def test_renamed_by_the_owner_stays(self):
        self.run_check(Server(repos__dev__Alpha=project("dev/Omega", 1)))
        self.assertUntouched()
        self.assertEqual(self.issues, ["Renamed: dev/Alpha"])

    def test_new_entry_is_remembered(self):
        del self.state["projects"]["dev/Beta"]
        self.assertEqual(self.run_check(Server()), [])
        self.assertEqual(self.state["projects"]["dev/Beta"], {"id": 2, "owner": 10, "versions": ["26.0", "27.3.1"]})
        self.assertEqual((self.issues, len(self.saves)), ([], 1))

    def test_changed_versions(self):
        self.run_check(Server(repos__dev__Alpha__readme=readme("For iOS 17.0 - 26.2")))
        self.assertEqual(self.issues, ["iOS versions changed: dev/Alpha"])
        text = self.server.sent[0][1]["body"]
        self.assertIn("- New: 26.2\n- No longer named: 26.1", text)
        self.assertEqual(self.state["projects"]["dev/Alpha"]["versions"], ["17.0", "26.2"])
        self.assertUntouched()

    def test_changed_versions_are_not_lost_if_the_report_fails(self):
        server = Server(repos__dev__Alpha__readme=readme("For iOS 17.0 - 26.2"))
        server.answers["repos/me/data/issues"] = ([], 500)
        with self.assertRaises(urllib.error.HTTPError):
            self.run_check(server)
        self.assertEqual(self.state["projects"]["dev/Alpha"]["versions"], ["17.0", "26.1"])
        self.assertEqual(self.saves, [])

    def test_versions_the_app_reads_itself(self):
        self.status["tweakTools"][0]["matrixURL"] = "https://raw.githubusercontent.com/dev/Alpha/HEAD/table.md"
        self.run_check(Server(repos__dev__Alpha__readme=readme("For iOS 99.9 and iOS 27.0")))
        self.assertEqual(self.issues, [])

    def test_pending_tool_is_ready_after_30_days(self):
        self.status["tweakTools"][1]["pending"] = True
        young = project("dev/Beta", 2, created_at="2026-12-12T10:00:00Z")
        files = releases("Beta.ipa", date="2026-12-12T12:00:00Z")
        for day, expected in ((10, []), (11, ["Ready for review: dev/Beta"])):
            with self.subTest(day):
                self.run_check(Server(repos__dev__Beta=young, repos__dev__Beta__releases=files), datetime.date(2027, 1, day))
                self.assertEqual(self.issues, expected)
                self.assertTrue(self.status["tweakTools"][1]["pending"], "only a person approves")

    def test_keeps_the_schedule_alive(self):
        self.state["saved"] = "2026-12-03"
        self.run_check(Server())
        self.assertEqual(self.saves, [])
        self.state["saved"] = "2026-12-02"
        self.run_check(Server())
        self.assertEqual((len(self.saves), self.state["saved"]), (1, "2027-01-01"))


class Versions(Case):
    LATER = "2026-12-31T00:00:00Z"

    def setUp(self):
        super().setUp()
        self.known = self.status["tweakTools"][0]["checked"] = {
            "version": "1.0", "date": "2026-12-30", "files": {"Alpha.ipa": "sha256:1.0"}}

    def published(self, *others, checked=release("1.0", "Alpha.ipa"), **changes):
        own = [] if checked == 404 else [checked]
        return Server(**{"repos__dev__Alpha__releases__tags__1.0": checked, "repos__dev__Alpha__releases": [*others, *own], **changes})

    def text(self):
        return self.server.sent[0][1]["body"]

    def test_quiet_as_long_as_nothing_changes(self):
        self.assertEqual(self.run_check(self.published()), [])
        self.assertEqual((self.issues, self.saves), ([], []))

    def test_only_one_report_for_each_checked_version(self):
        newest = release("3.0", "Alpha.ipa", "Notes.txt", date="2026-12-31T09:00:00Z")
        server = self.published(release("2.0", "Alpha.ipa", date=self.LATER), newest)
        self.assertEqual(self.run_check(server), [])
        self.assertEqual(self.issues, ["New version: dev/Alpha"])
        for part in ("| Checked | `1.0` on 2026-12-30 |", "| Newest | `3.0` |", "| Published | 2026-12-31 |",
                     "| `Alpha.ipa`, `Notes.txt` |", "Nothing was changed", "<!-- watch:release:dev/Alpha:1.0 -->"):
            self.assertIn(part, self.text())
        self.assertUntouched()
        self.assertEqual(self.saves, [])
        reported = [{"body": self.text(), "state": "open", "user": {"login": watch.BOT}}]
        later = release("4.0", "Alpha.ipa", date="2027-01-01T00:00:00Z")
        self.run_check(self.published(newest, later, repos__me__data__issues=reported))
        self.assertEqual(self.issues, [], "a daily release must not flood anybody")
        self.known.update(version="3.0", files=watch.files_of(newest))
        self.run_check(self.published(newest, later, repos__me__data__issues=reported, **{"repos__dev__Alpha__releases__tags__3.0": newest}))
        self.assertEqual(self.issues, ["New version: dev/Alpha"])

    def test_what_is_no_new_version(self):
        for reason, other in {
            "older": release("0.9", "Alpha.ipa", date="2026-10-01T00:00:00Z"), "without files": release("2.0", date=self.LATER),
            "draft": release("2.0", "Alpha.ipa", date=self.LATER, draft=True),
            "test version": release("2.0", "Alpha.ipa", date=self.LATER, prerelease=True),
        }.items():
            with self.subTest(reason):
                self.assertEqual(self.run_check(self.published(other)), [])
                self.assertEqual(self.issues, [])

    def test_everything_counts_after_a_test_version(self):
        for prerelease in (True, False):
            with self.subTest(prerelease):
                other = release("2.0", "Alpha.ipa", date=self.LATER, prerelease=prerelease)
                self.run_check(self.published(other, checked=release("1.0", "Alpha.ipa", prerelease=True)))
                self.assertEqual(self.issues, ["New version: dev/Alpha"])

    def test_changed_files_are_reported(self):
        replaced = release("1.0", "Alpha.ipa")
        replaced["assets"][0]["digest"] = "sha256:other"
        keys = set()
        for line, now in {"Replaced: `Alpha.ipa`": replaced, "Added: `More.ipa`": release("1.0", "Alpha.ipa", "More.ipa"),
                          "Gone: `Alpha.ipa`": release("1.0"), "Gone: `Alpha.ipa` ": 404}.items():
            with self.subTest(line):
                self.assertEqual(self.run_check(self.published(checked=now)), [])
                self.assertEqual(self.issues, ["Files changed: dev/Alpha"])
                self.assertIn(f"\n\n- {line.strip()}\n\n", self.text())
                self.assertUntouched()
                keys.add(self.text().split("<!-- ")[1])
        self.assertEqual(len(keys), 3, "another change is another report")

    def test_withdrawn_version(self):
        older = release("0.9", "Alpha.ipa", date="2026-10-01T00:00:00Z")
        self.run_check(self.published(older, checked=404))
        self.assertEqual(self.issues, ["Files changed: dev/Alpha"], "an older version is not a new one")
        self.run_check(self.published(release("1.1", "Alpha.ipa", date=self.LATER), older, checked=404))
        self.assertEqual(self.issues, ["Files changed: dev/Alpha", "New version: dev/Alpha"])

    def test_old_files_without_a_checksum(self):
        self.known["files"] = {"Alpha.ipa": "id:5"}
        for number, expected in ((5, []), (6, ["Files changed: dev/Alpha"])):
            with self.subTest(number):
                self.run_check(self.published(checked=release("1.0", assets=[{"name": "Alpha.ipa", "id": number, "digest": None}])))
                self.assertEqual(self.issues, expected)

    def test_names_cannot_contain_a_message(self):
        self.run_check(self.published(release("2.0/<b>@eve", "see evil.example/eve", date=self.LATER)))
        self.assertIn("| Newest | (unusual name) |", self.text())
        self.assertNotIn("eve", self.text())

    def test_two_entries_for_one_project(self):
        self.status["tweakTools"].append({**self.status["tweakTools"][0], "id": "alpha-old"})
        self.run_check(self.published(release("2.0", "Alpha.ipa", date=self.LATER)))
        self.assertEqual(self.issues, ["New version: dev/Alpha"])
        self.run_check(self.published(repos__dev__Alpha=404))
        self.assertEqual(self.tools, ["beta"])

    def test_trouble_is_visible_but_harmless(self):
        server = self.published(checked=503, repos__dev__Beta__readme=readme("iOS 27.4"))
        self.assertEqual(len(self.run_check(server)), 1)
        self.assertEqual(self.issues, ["iOS versions changed: dev/Beta"])


class New(Case):
    def finding(self, found=None, **changes):
        answers = {"repos/new/Tool/readme": readme(GOOD), "repos/new/Tool/releases": releases("Tool.ipa", "source.txt"),
                   "users/new": OWNER, SEARCH: {"items": [found or project("new/Tool", 50, 500)]}}
        server = Server()
        server.answers.update({**answers, **{key.replace("__", "/"): value for key, value in changes.items()}})
        return server

    def mark(self, kind="new", state="open", who=watch.BOT):
        return [{"body": f"text\n\n<!-- watch:{kind}:new/Tool -->", "state": state, "user": {"login": who}}]

    def test_listed_without_a_link_and_reported(self):
        found = project("new/Tool", 50, 500, description="Get it at evil.example", homepage="https://evil.example")
        self.assertEqual(self.run_check(self.finding(found)), [])
        self.assertEqual(self.status["tweakTools"][2:], [{
            "id": "tool", "name": "Tool", "developer": "new", "url": "https://github.com/new/Tool", "text": {
                "de": "Bei der täglichen Suche gefunden. Ob es auf deinem Gerät läuft und ob es sicher ist, ist noch nicht geprüft. "
                      "Auf der Projektseite steht: iOS 26.0 bis 27.3.1.",
                "en": "Found by the daily search. Whether it runs on your device and whether it is safe has not been checked yet. "
                      "The project page says: iOS 26.0 to 27.3.1."},
            "date": "2027-01-01", "pending": True, "ranges": [{"minVersion": "26.0", "maxVersion": "27.3.1"}], "maxA": 99, "maxM": 99}])
        self.assertEqual((self.status["updated"], self.state["projects"]["new/Tool"]), ("2027-01-01", {"id": 50, "owner": 500}))
        message, status, state, issues = self.saves[0]
        self.assertEqual((message, len(status["tweakTools"]), issues), ("List new/Tool as not checked yet", 3, 0), "saved before it is reported")
        self.assertIn("new/Tool", state["projects"], "protected against a takeover from the start")
        self.assertEqual(self.issues, ["New tool: new/Tool"])
        self.assertEqual(self.server.sent[0][1]["assignees"], ["me"], "otherwise nobody is notified")
        text = self.server.sent[0][1]["body"]
        for part in ("now lists it as “New, not checked yet”, without a link", "GPL-3.0", "26.0 to 27.3.1", "respring, sandbox escape", ".ipa",
                     "**Approve it**", "**Reject it:** close this issue", "<!-- watch:new:new/Tool -->"):
            self.assertIn(part, text)
        self.assertNotIn("evil", json.dumps(self.status) + text)

    def test_listed_only_for_the_versions_it_promises(self):
        text = "respring, airlift\n**iOS 17.0 – 18.7.1** and 26.0 – 27.2 beta 2\nPatched in iOS 27.2 beta 3"
        self.run_check(self.finding(repos__new__Tool__readme=readme(text)))
        tool = self.status["tweakTools"][2]
        self.assertEqual(tool["ranges"], [{"minVersion": "17.0", "maxVersion": "18.7.1"}, {"minVersion": "26.0", "maxVersion": "27.1.99"}])
        self.assertTrue(tool["text"]["de"].endswith("iOS 17.0 bis 18.7.1, 26.0 bis 27.2 Beta."))
        self.assertTrue(tool["text"]["en"].endswith("iOS 17.0 to 18.7.1, 26.0 to 27.2 beta."))
        self.assertIn("| iOS versions in the README | 17.0 to 18.7.1, 26.0 to 27.2 beta |", self.server.sent[0][1]["body"])

    def test_claim_about_a_protection_is_reported_as_well(self):
        self.run_check(self.finding(repos__new__Tool__readme=readme(GOOD + "\nA SPTM bypass.")))
        self.assertEqual((self.tools, self.issues), (["alpha", "beta", "tool"], ["Possible bypass: new/Tool", "New tool: new/Tool"]))

    def test_stays_as_it_is_until_a_person_decides(self):
        self.run_check(self.finding())
        before, self.saves = copy.deepcopy(self.status), []
        for _ in range(2):
            self.assertEqual(self.run_check(self.finding(repos__new__Tool=project("new/Tool", 50, 500), repos__me__data__issues=self.mark())), [])
            self.assertEqual((self.issues, self.saves, self.status), ([], [], before))
        self.run_check(self.finding(repos__new__Tool=project("new/Tool", 50, 666), repos__me__data__issues=self.mark()))
        self.assertEqual((self.tools, self.issues), (["alpha", "beta"], ["Removed: new/Tool"]))

    def test_report_is_made_up_for(self):
        server = self.finding(repos__me__data__issues=([], 500))
        with self.assertRaises(urllib.error.HTTPError):
            self.run_check(server)
        self.assertEqual((self.tools, len(self.saves)), (["alpha", "beta", "tool"], 1))
        self.run_check(self.finding(repos__new__Tool=project("new/Tool", 50, 500)))
        self.assertEqual((self.tools, self.issues), (["alpha", "beta", "tool"], ["Ready for review: new/Tool"]))

    def test_closing_the_issue_rejects_a_tool(self):
        known = {"repos__new__Tool": project("new/Tool", 50, 500)}
        for kind in ("new", "ready"):
            with self.subTest(kind):
                self.setUp()
                self.run_check(self.finding())
                self.saves, closed = [], self.mark(kind, "closed")
                self.assertEqual(self.run_check(self.finding(**known, repos__me__data__issues=closed)), [])
                self.assertEqual((self.issues, [save[0] for save in self.saves]), ([], ["Remove new/Tool: rejected"]))
                self.assertUntouched(updated="2027-01-01")
                # Neither found again nor under a new name.
                for name in ("new/Tool", "new/Other"):
                    server = self.finding(project(name, 50, 500), **known, repos__me__data__issues=closed)
                    server.answers.update({f"repos/{name}/readme": readme(GOOD), f"repos/{name}/releases": releases("Tool.ipa")})
                    self.run_check(server)
                    self.assertEqual(self.issues, [])
                    self.assertUntouched(updated="2027-01-01")

    def test_nobody_else_can_reject_a_tool(self):
        self.run_check(self.finding())
        for issues in (self.mark("new", "closed", "stranger"), self.mark("new", "closed", "stranger") + self.mark(), self.mark("new", "closed") + self.mark()):
            self.run_check(self.finding(repos__new__Tool=project("new/Tool", 50, 500), repos__me__data__issues=issues))
            self.assertEqual(self.tools, ["alpha", "beta", "tool"])

    def test_closing_the_issue_keeps_an_approved_tool(self):
        self.run_check(self.finding())
        del self.status["tweakTools"][2]["pending"]
        self.run_check(self.finding(repos__new__Tool=project("new/Tool", 50, 500), repos__me__data__issues=self.mark("new", "closed")))
        self.assertEqual((self.tools, self.issues), (["alpha", "beta", "tool"], []))

    def test_reported_but_not_listed(self):
        jailbreak = [{"name": "Un c0ver"}, {"name": "T", "info": {"website": {"url": "https://github.com/New/tool/releases"}}}]
        for reason, name, changes in (
            ("unusual", "new/evil.example", {}), ("unusual", "new/" + "x" * 31, {}), ("already has this name", "new/al-pha", {}),
            ("already has this name", "new/BETA", {}), ("already has this name", "new/alphaplus", {}), ("already has this name", "new/Exploit", {}),
            ("already has this name", "new/unc0ver", {watch.APPLEDB: jailbreak}),
            ("jailbreak from AppleDB", "new/Tool", {watch.APPLEDB: jailbreak}), ("removed before", "new/Tool", {}),
            ("no way around", "new/Tool", {"repos/new/Tool/readme": readme("iOS 26.0 - 27.0: a SpringBoard tweak, respring afterwards")}),
            ("no clear range", "new/Tool", {"repos/new/Tool/readme": readme("respring, airlift\niOS 27.0. Not supported: iOS 27.1 - 27.2")}),
        ):
            with self.subTest(f"{reason}: {name}"):
                self.setUp()
                if reason == "removed before":
                    self.status["blockedLinks"] = ["https://github.com/NEW/Tool"]
                self.state["ignored"] = ["gone:NEW/Tool"]
                before, server = copy.deepcopy(self.status), self.finding(project(name, 50, 500))
                server.answers.update({f"repos/{name}/readme": readme(GOOD), f"repos/{name}/releases": releases("Tool.ipa"), **changes})
                self.assertEqual(self.run_check(server), [])
                self.assertEqual((self.issues, self.status, self.saves), ([f"New tool: {name}"], before, []))
                self.assertRegex(self.server.sent[0][1]["body"], r"does \*\*not\*\* list it yet, because [^.]*" + reason)

    def test_known_ones_are_not_reported_again(self):
        for who, expected in ((watch.BOT, []), ("stranger", ["New tool: new/Tool"])):
            with self.subTest(who):
                self.setUp()
                self.run_check(self.finding(repos__me__data__issues=self.mark(state="closed", who=who)))
                self.assertEqual(self.issues, expected)
        self.setUp()
        self.state["ignored"] = ["new:new/Tool"]
        self.run_check(self.finding())
        self.assertEqual(self.issues, [])
        self.run_check(self.finding(project("dev/Beta", 2)))
        self.assertEqual(self.issues, [])

    def test_every_rule_counts(self):
        bad = {
            "fork": dict(fork=True), "archived": dict(archived=True), "no licence": dict(license=None),
            "unclear licence": dict(license={"spdx_id": "NOASSERTION"}), "no source code": dict(language=None), "few stars": dict(stargazers_count=99),
            "too new": dict(created_at="2026-12-03T00:00:00Z"), "odd name": dict(full_name="new/Tool<b>"),
        }
        for reason, changes in bad.items():
            with self.subTest(reason):
                self.assertEqual(self.run_check(self.finding({**project("new/Tool", 50, 500), **changes})), [])
                self.assertEqual(self.issues, [])
        for reason, address, answer in (
            ("no README", "readme", 404), ("no iOS version", "readme", readme("respring springboard for iOS")),
            ("one method", "readme", readme("respring on iOS 27.0")), ("no download", "releases", []),
            ("only source code", "releases", releases("source.txt")), ("draft", "releases", releases("Tool.ipa", draft=True)),
            ("download too new", "releases", releases("Tool.ipa", date="2026-12-03T00:00:00Z")),
        ):
            with self.subTest(reason):
                self.assertEqual(self.run_check(self.finding(**{"repos__new__Tool__" + address: answer})), [])
                self.assertEqual(self.issues, [])
        for reason, owner in (("few followers", {**OWNER, "followers": 99}), ("new account", {**OWNER, "created_at": "2025-01-03T00:00:00Z"})):
            with self.subTest(reason):
                self.assertEqual(self.run_check(self.finding(users__new=owner)), [])
                self.assertEqual(self.issues, [])

    def test_not_too_many_at_once(self):
        server = self.finding()
        names = [f"new/Tool{number}" for number in range(8)]
        server.answers[SEARCH] = {"items": [project(name, 100 + number, stargazers_count=100 + number) for number, name in enumerate(names)]}
        for name in names:
            server.answers.update({f"repos/{name}/readme": readme(GOOD), f"repos/{name}/releases": releases("Tool.ipa")})
        self.run_check(server)
        self.assertEqual(self.issues, [f"New tool: new/Tool{number}" for number in (7, 6, 5, 4, 3)])
        self.assertEqual(self.tools, ["alpha", "beta", "tool7", "tool6", "tool5", "tool4", "tool3"])

    def test_search_trouble_is_visible_but_harmless(self):
        problems = self.run_check(self.finding(**{SEARCH.replace("/", "__"): 503, "repos__dev__Alpha__readme": readme("iOS 27.4")}))
        self.assertEqual(len(problems), 2, "the search for tools and the one for protections")
        self.assertEqual(self.issues, ["iOS versions changed: dev/Alpha"])

    def test_new_website_in_appledb(self):
        rows = [{"name": "A", "info": {"website": {"url": url}}} for url in (
            "https://github.com/a/b", "https://new.example/x", "http://plain.example", "https://bad host/", "https://[x")[:4]]
        server = self.finding(project("new/Tool", 50, fork=True))
        server.answers[watch.APPLEDB] = rows + [{"name": "B"}, {"name": "C", "info": {"website": None}}]
        self.run_check(server)
        self.assertEqual(self.issues, ["New website in AppleDB: new.example"])


class Evidence(Case):
    def test_only_statements_about_protections_count(self):
        text = "# Exploit\n\nA new icon!\n\n> **MIE** does\n> not block it.\n\n- Works on iOS 27.4"
        self.assertEqual(self.run_check(Server(repos__team__Exploit__readme=readme(text))), [])
        self.assertEqual((self.issues, self.saves), ([], []))

    def test_changed_statements_are_reported_once(self):
        server = Server(repos__team__Exploit__readme=readme("# Exploit\nThe SPTM is now bypassed, says <b>Eve</b>."))
        self.assertEqual(self.run_check(server), [])
        self.assertEqual(self.issues, ["Evidence changed: team/Exploit"])
        text = self.server.sent[0][1]["body"]
        self.assertIn("- New statements about: SPTM\n- No longer there, about: MIE", text)
        self.assertNotIn("Eve", text, "never texts written by other people")
        self.assertEqual(list(self.state["statements"][EXPLOIT].values()), ["SPTM"])
        self.assertUntouched()
        self.run_check(server)
        self.assertEqual(len(self.issues), 1)

    def test_release_notes_are_read_if_they_are_the_evidence(self):
        self.run_check(Server(repos__dev__alpha__releases=releases(text="- Fix a crash\n- Add TXM and SPTM bypass")))
        self.assertEqual(self.issues, ["Evidence changed: dev/alpha"])
        self.assertIn("- New statements about: SPTM, TXM\n\n", self.server.sent[0][1]["body"])

    def test_first_time_is_only_remembered(self):
        del self.state["statements"]
        self.assertEqual(self.run_check(Server()), [])
        self.assertEqual(self.issues, [])
        self.assertEqual({url: list(known.values()) for url, known in self.saves[0][2]["statements"].items()}, {EXPLOIT: ["MIE"], NOTES: []})

    def test_trouble_changes_nothing(self):
        before = copy.deepcopy(self.state["statements"])
        self.assertEqual(len(self.run_check(Server(repos__team__Exploit__readme=503))), 1)
        self.assertEqual((self.issues, self.state["statements"]), ([], before))
        self.run_check(Server(repos__team__Exploit=project("team/Exploit", 3, 66), repos__team__Exploit__readme=readme("SPTM is gone.")))
        self.assertEqual(self.issues, ["Removed: team/Exploit"], "somebody else's text is no evidence")

    def test_change_is_not_lost_if_the_report_fails(self):
        server = Server(repos__team__Exploit__readme=readme("SPTM is gone."))
        server.answers["repos/me/data/issues"] = ([], 500)
        with self.assertRaises(urllib.error.HTTPError):
            self.run_check(server)
        self.assertEqual((list(self.state["statements"][EXPLOIT].values()), self.saves), (["MIE"], []))


class Bypass(Case):
    def finding(self, text="A SPTM bypass + TXM bypass for iOS 27.0 - 27.3", description="By <b>Eve</b>", **changes):
        found = project("new/Way", 60, 600, **{"stargazers_count": 50, "created_at": "2026-12-31T00:00:00Z", "description": description, **changes})
        server = Server(users__new={"created_at": "2026-12-30T00:00:00Z", "followers": 3})
        server.answers.update({SEARCH: {"items": [found]}, "repos/new/Way/readme": readme(text) if text else 404})
        return server

    def test_reported_at_once_but_changes_nothing(self):
        self.assertEqual(self.run_check(self.finding()), [])
        self.assertEqual(self.issues, ["Possible bypass: new/Way"])
        self.assertUntouched()
        self.assertEqual(self.saves, [])
        text = self.server.sent[0][1]["body"]
        for part in ("| SPTM, TXM |", "27.0 to 27.3", "since 2026-12-30, 3 followers", "Nothing was changed", "<!-- watch:bypass:new/Way -->"):
            self.assertIn(part, text)
        self.assertNotIn("Eve", text, "never texts written by other people")

    def test_what_counts_as_a_claim(self):
        for text, expected in {
            "# way\n\nA12/A13 PPL Bypass by me": "PPL", "Pointer Authentication bypass, iOS 27": "PAC",
            "Kernel r/w for iPhone on iOS 27.3.1": "Kernel", "Kernel exploit and MIE bypass for iOS 27.0": "Kernel, MIE",
        }.items():
            with self.subTest(text):
                self.run_check(self.finding(text))
                self.assertEqual(self.issues, ["Possible bypass: new/Way"])
                self.assertIn(f"| Claims to get past | {expected} |", self.server.sent[0][1]["body"])

    def test_every_rule_counts(self):
        for reason, text in {
            "no README": "", "no claim": "Notes about SPTM on iOS 27.3", "only further down": "Hello. " * 150 + "SPTM bypass for iOS 27.3",
            "negated": "This is **not** the SPTM bypass for iOS 27.", "missing": "Works up to iOS 27.3 due to lack of an SPTM bypass",
            "other system": "PPL bypass for Windows 11", "a proxy": "Bypass it with a PAC file", "old versions": "PAC bypass on iOS 26.1",
            "known kernel": "Kernel exploit for iOS 27.0 - 27.2.1", "kernel of what": "Kernel exploit for iPhone",
        }.items():
            with self.subTest(reason):
                self.assertEqual(self.run_check(self.finding(text)), [])
                self.assertEqual(self.issues, [])
        for reason, changes in {"fork": dict(fork=True), "few stars": dict(stargazers_count=49), "odd name": dict(full_name="new/Way<b>")}.items():
            with self.subTest(reason):
                self.assertEqual(self.run_check(self.finding(**changes)), [])
                self.assertEqual(self.issues, [])

    def test_known_ones_are_not_reported(self):
        self.run_check(self.finding(id=3))
        self.assertEqual(self.issues, [], "already linked as evidence")
        self.state["ignored"] = ["bypass:new/Way"]
        self.run_check(self.finding())
        self.assertEqual(self.issues, [])

    def test_not_searched_without_protections_in_the_app(self):
        del self.status["entries"][0]["layers"]
        self.run_check(self.finding())
        self.assertEqual(self.issues, [])


class Reading(unittest.TestCase):
    def test_sentences(self):
        text = "# Title\nOne line\nthat goes on. **Bold.** Next\n\n- `item` a\n* item b\n| cell | SPTM |\n> quote"
        self.assertEqual(watch.sentences(text), ["Title One line that goes on.", "Bold.", "Next", "- item a", "item b", "cell", "SPTM", "quote"])

    def test_statements_ignore_looks(self):
        first, second = "Uses **SPTM**, see\n`TXM` 2.0!", "uses SPTM see TXM 2.0"
        self.assertEqual(watch.statements(first), watch.statements(second))
        self.assertEqual(list(watch.statements(first).values()), ["SPTM, TXM"])
        self.assertNotEqual(watch.statements(first), watch.statements(second.replace("2.0", "3.0")))
        self.assertEqual(watch.statements("A pac-man with a mie noodle and a package"), {})

    def test_versions(self):
        text = "iOS 26.0–27.4 beta, iPadOS 18.7.1\nmacOS 15.6 and Ubuntu 24.04\nv1.17.0 for iOS 27.0.1.\nbios 22.1\niOS 27.123 1.26.3"
        self.assertEqual(watch.ios_versions(text), ["18.7.1", "26.0", "27.0.1", "27.4"])

    def test_ranges(self):
        for line, expected in {
            # As real projects write it.
            "**iPhone and iPad running iOS/iPadOS 17.0 – 18.7.1, or 26.0 – 26.0.1.**": ["17.0 to 18.7.1", "26.0 to 26.0.1"],
            "Utilizes DarkSword. iOS 17.0 - iOS 18.7.1 & iOS 26.0.x, excluding M5 and A19.": ["17.0 to 18.7.1"],
            "Supports iOS versions 14.0 through 18.0/18.1b4": ["14.0 to 18.0"],
            "- iOS **16.0–27.4 Beta 1**": ["16.0 to 27.4 beta"], "Themes directly on iOS (18.0 – 27.2 beta 2).": ["18.0 to 27.2 beta"],
            "Customize iOS 17 to 26.x without a jailbreak": ["17.0 to 26.x"],
            "Supports iOS 17.0 - 27.4 beta 1. Some features need the Unlock (iOS 17.0 - 18.7.1)": ["17.0 to 27.4 beta"],
            # Other systems, other numbers, no range, and nothing at all.
            "Needs macOS 14.0 - 15.0 and iOS 26.0 - 27.2": ["26.0 to 27.2"], "iOS 26.0 - 27.2, Xcode 26.1 - 26.3": ["26.0 to 27.2"],
            "iOS 18.5 - 17.0": [], "iOS 27.0 beta 1 - 27.0 beta 4": [], "iOS 27.2 beta 1 – beta 2": [], "iOS 15 – 18": [], "iOS 27.0": [],
            "Version 1.17.0 - 18.1 for iOS": [], "iOS: 2.17.0 - 18.1.2.3": [], "17.0 - 18.1": [], "": [],
            # It does not work there.
            "iOS 27.2 - 27.3: ❌": [], "Patched in iOS 27.2 - 27.3": [], "iOS 27.2 - 27.3 is not supported": [], "It doesn’t run on iOS 27.2 - 27.3": [],
        }.items():
            self.assertEqual(watch.spans(line), expected, line)
        self.assertEqual(watch.spans("# Tool\niOS 27.0\nNot for iOS 18.0 - 18.5\niOS 26.0 - 26.1\niOS 17.0 - 17.1"), ["26.0 to 26.1"], "first line that fits")

    def test_limits(self):
        for span, highest in (("17.0 to 18.7.1", "18.7.1"), ("17.0 to 26.x", "26.99"), ("17.0 to 26.0.x", "26.0.99"), ("17.0 to 27.2 beta", "27.1.99"),
                              ("17.0 to 27.0 beta", "26.99.99"), ("17.0 to 27.2.1 beta", "27.2.0")):
            self.assertEqual(watch.limits(span), ("17.0", highest))

    def test_names(self):
        for url, name in (("https://github.com/a/b", "a/b"), ("https://github.com/a/b/releases/tag/3", "a/b"), ("https://github.com/a", None),
                          ("https://github.com.evil.org/a/b", None), ("https://support.apple.com/a/b", None), ("https://github.com/a/b%20c", None)):
            self.assertEqual(watch.name_of(url), name, url)


class Saving(unittest.TestCase):
    """With real git: this folder, a server and somebody else who changes the same repository."""
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        base = pathlib.Path(folder.name)
        self.server, self.own, self.other = base / "server.git", base / "own", base / "other"
        self.git(base, "init", "--quiet", "--bare", "--initial-branch=main", "server.git")
        self.git(base, "clone", "--quiet", "server.git", "own")
        (self.own / "tools").mkdir()
        for file in ("status.json", "tools/watch_state.json", "README.md"):
            (self.own / file).write_text("1\n2\n3\n4\n5\n")
        self.git(self.own, "checkout", "--quiet", "-B", "main")
        self.git(self.own, "add", ".")
        self.git(self.own, "-c", "user.name=a", "-c", "user.email=a@b", "commit", "--quiet", "-m", "Start")
        self.git(self.own, "push", "--quiet", "--set-upstream", "origin", "main")
        self.git(base, "clone", "--quiet", "server.git", "other")

    def git(self, folder, *arguments):
        return subprocess.run(["git", *arguments], cwd=folder, check=True, capture_output=True, text=True).stdout.strip()

    def test_commits_only_its_own_files(self):
        (self.own / "status.json").write_text("new")
        (self.own / "README.md").write_text("accident")
        watch.commit(self.own, "Remove dev/Alpha: no longer exists")
        self.assertEqual(self.git(self.server, "show", "main:status.json"), "new")
        self.assertEqual(self.git(self.server, "show", "main:README.md"), "1\n2\n3\n4\n5")
        self.assertEqual(self.git(self.server, "log", "-1", "--format=%an|%s", "main"), watch.BOT + "|Remove dev/Alpha: no longer exists")

    def test_nothing_to_save(self):
        watch.commit(self.own, "Nothing")
        self.assertEqual(self.git(self.server, "rev-list", "--count", "main"), "1")

    def test_somebody_else_was_faster(self):
        (self.other / "README.md").write_text("theirs")
        self.git(self.other, "-c", "user.name=a", "-c", "user.email=a@b", "commit", "--quiet", "-am", "Theirs")
        self.git(self.other, "push", "--quiet")
        (self.own / "status.json").write_text("ours")
        watch.commit(self.own, "Ours")
        self.assertEqual((self.git(self.server, "show", "main:README.md"), self.git(self.server, "show", "main:status.json")), ("theirs", "ours"))


class Files(unittest.TestCase):
    """The real files. This also finds mistakes made while editing them by hand."""
    def setUp(self):
        self.status = json.loads((watch.ROOT / "status.json").read_text(encoding="utf-8"))
        self.state = json.loads((watch.ROOT / "tools" / "watch_state.json").read_text(encoding="utf-8"))

    def test_status(self):
        tomorrow = datetime.date.today() + datetime.timedelta(1)
        self.assertEqual(self.status["schemaVersion"], 1)
        self.assertLessEqual(datetime.date.fromisoformat(self.status["updated"]), tomorrow)
        tools = self.status["tweakTools"]
        self.assertEqual(len({tool["id"] for tool in tools}), len(tools))
        for tool in tools:
            with self.subTest(tool["id"]):
                self.assertTrue(watch.name_of(tool["url"]))
                self.assertTrue(tool["text"]["de"] and tool["text"]["en"] and tool["developer"])
                self.assertTrue(tool.get("ranges") or tool.get("targets"))
                self.assertIn(tool.get("pending", True), (True, False))
                datetime.date.fromisoformat(tool["date"])
                for target in tool.get("targets", []):
                    self.assertIn(target["level"], ("confirmed", "untested", "experimental"), "the app rejects the whole file otherwise")
                    self.assertTrue(type(target.get("problem", 0)) is int and target.get("problem", 0) >= 0, "the number of an issue")
                for report in tool.get("reports", []):
                    self.assertRegex(report["device"], r"^(iPhone|iPad)\d+,\d+$")
                    self.assertRegex(report["build"], r"^\d\d[A-Z]\d+$", "test versions of iOS do not count")
                    self.assertTrue(watch.same(watch.name_of(report["url"]), watch.name_of(tool["url"])))
                combinations = [(report["device"], report["build"]) for report in tool.get("reports", [])]
                self.assertEqual(len(set(combinations)), len(combinations))
                if tool.get("pending"):
                    continue
                self.assertNotIn("has not been checked yet", tool["text"]["en"], "an approved tool needs its own text")
                self.assertLess(max(tool.get("maxA", 0), tool.get("maxM", 0)), watch.ANY_CHIP, "an approved tool needs its real chips")
                checked = tool["checked"]
                datetime.date.fromisoformat(checked["date"])
                self.assertNotEqual(watch.plain(checked["version"]), "(unusual name)")
                self.assertTrue(checked["files"])
                for file, known in checked["files"].items():
                    self.assertNotEqual(watch.plain(file), "(unusual name)")
                    self.assertRegex(known, r"^(sha256:[0-9a-f]{64}|id:\d+)$")
                for other in tools:
                    if other["url"] == tool["url"]:
                        self.assertEqual(other["checked"], checked, "both entries mean the same files")
        for entry in self.status["entries"]:
            for source in entry["sources"]:
                self.assertRegex(source["url"], r"^https://github\.com/")
            self.assertLessEqual(watch.numbers(entry["minVersion"]), watch.numbers(entry["maxVersion"]))
            for layer in entry["layers"]:
                with self.subTest(layer["name"]):
                    self.assertIn(layer["state"], ("documented", "partial", "unverified"))
                    self.assertTrue(layer["sources"] and {source["id"] for source in entry["sources"]}.issuperset(layer["sources"]))
        for host in self.status["trustedHosts"]:
            self.assertRegex(host, watch.HOST)
        blocked = {watch.name_of(url).lower() for url in self.status.get("blockedLinks", [])}
        self.assertFalse(blocked & {watch.name_of(tool["url"]).lower() for tool in tools})

    def test_state(self):
        self.assertEqual(set(self.state), {"saved", "ignored", "projects", "statements"})
        self.assertLessEqual(set(self.state["statements"]), set(watch.proofs(self.status)))
        for name, known in self.state["projects"].items():
            self.assertRegex(name, watch.NAME)
            self.assertTrue(isinstance(known["id"], int) and isinstance(known["owner"], int))

    def test_removing_keeps_everything_else(self):
        for tool in self.status["tweakTools"]:
            with self.subTest(tool["id"]):
                status, name = copy.deepcopy(self.status), watch.name_of(tool["url"])
                watch.Watch(None, status, {"projects": {}}, TODAY, None).remove(name)
                self.assertEqual(status.pop("blockedLinks"), self.status.get("blockedLinks", []) + ["https://github.com/" + name])
                expected = {**self.status, "updated": max(self.status["updated"], "2027-01-01"),
                            "tweakTools": [other for other in self.status["tweakTools"] if other["url"] != tool["url"]]}
                expected.pop("blockedLinks", None)
                self.assertEqual(status, expected)


if __name__ == "__main__":
    unittest.main()

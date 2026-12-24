import itertools, json, re, sys, tempfile, threading, time, unittest
from http.client import HTTPConnection
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.argv = sys.argv[:1]  # server.py reads a port from argv
import server
import pilot
import studio

USAGE = {"input_tokens": 10, "output_tokens": 30, "cache_creation_input_tokens": 5,
         "cache_read_input_tokens": 100}

CLOCK = itertools.count()     # each message is one second after the previous one


def say(mid, *blocks, stop=None, usage=USAGE):
    minute, second = divmod(next(CLOCK), 60)
    return {"type": "assistant", "timestamp": f"2026-01-01T00:{minute:02}:{second:02}Z", "message": {
        "id": mid, "usage": usage, "content": list(blocks), "stop_reason": stop}}


def use(cid, tool="Read", path="a.txt"):
    return {"type": "tool_use", "id": cid, "name": tool, "input": {"file_path": path}}


def result(cid, error=False):
    return {"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": cid, "is_error": error}]}}


def write(path, *records):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join((r if isinstance(r, str) else json.dumps(r)) + "\n"
                            for r in records), "utf-8")


def add(path, *records):
    with open(path, "a", encoding="utf-8") as f:
        f.writelines(json.dumps(r) + "\n" for r in records)


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        old = server.PROJECTS
        self.addCleanup(setattr, server, "PROJECTS", old)
        self.addCleanup(server.LOGS.clear)
        server.PROJECTS = Path(tmp.name)
        self.main = server.PROJECTS / "proj" / "s1.jsonl"

    def agent(self, name, meta, *records):
        path = self.main.parent / "s1" / "subagents" / f"agent-{name}.jsonl"
        write(path, *records)
        if meta is not None:
            path.with_suffix(".meta.json").write_text(json.dumps(meta), "utf-8")

    def people(self, wanted=""):
        return {p["id"]: p for p in server.state(wanted)["people"]}

    def boss(self):
        return self.people()["manager"]


class Counting(Base):
    def test_split_message_counted_once(self):
        write(self.main, say("m1", {"type": "text"}), say("m1", use("c1")), say("m1", use("c2", path="b")))
        m = self.boss()
        self.assertEqual((m["new"], m["cached"], m["output"], m["actions"]), (45, 100, 30, 2))

    def test_half_written_line(self):
        write(self.main, say("m1"))
        line = json.dumps(say("m2"))
        with open(self.main, "a") as f:
            f.write(line[:20])
        self.assertEqual(self.boss()["output"], 30)
        with open(self.main, "a") as f:
            f.write(line[20:] + "\n")
        self.assertEqual(self.boss()["output"], 60)
        self.assertEqual(self.boss()["output"], 60)  # repeated polling

    def test_failed_and_repeated(self):
        write(self.main, say("m1", use("c1")), result("c1"), say("m2", use("c2")), result("c2"),
              say("m3", use("c3", "Bash")), result("c3", True))
        m = self.boss()
        self.assertEqual((m["failed"], m["repeated"], m["useful"], m["wasted"]), (1, 1, 33, 60))

    def test_read_after_edit_not_repeat(self):
        write(self.main, say("m1", use("c1")), say("m2", use("c2", "Edit")), say("m3", use("c3")))
        self.assertEqual(self.boss()["repeated"], 0)


class Team(Base):
    def test_named_and_unknown(self):
        write(self.main, say("m1"))
        self.agent("a", {"agentType": "general-purpose", "description": "Kai: build it"}, say("x"))
        self.agent("b", {"agentType": "code-reviewer", "description": "look"}, say("y"))
        p = self.people()
        self.assertEqual((p["kai"]["runs"], p["kai"]["task"]), (1, "build it"))
        self.assertEqual(p["temp-code-reviewer"]["zone"], "temp")


class Damaged(Base):
    def test_no_sessions(self):
        s = server.state("x")
        self.assertEqual((s["session"], s["sessions"], s["chat"]), (None, [], []))
        self.assertEqual({p["state"] for p in s["people"]}, {"idle"})      # the team waits for a task

    def test_empty_and_broken(self):
        write(self.main)
        self.assertEqual(self.boss()["actions"], 0)
        self.assertIsNone(self.boss()["useful"])
        write(self.main, "{broken", "[1]", "null", "", say("m1"))
        self.agent("e", {})
        self.assertEqual(self.boss()["output"], 30)

    def test_missing_meta(self):
        write(self.main, say("m1"))
        self.agent("a", None, say("x"))
        self.assertEqual(self.people()["temp-helper"]["runs"], 1)

    def test_unknown_session_falls_back(self):
        write(self.main, say("m1"))
        self.assertEqual(server.state("../nope")["session"], "s1")


class Http(Base):
    def setUp(self):
        super().setUp()
        write(self.main, say("m1"))
        httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        self.port = httpd.server_address[1]
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)

    def get(self, host, method="GET", url="/api/state"):
        c = HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request(method, url, headers={"Host": host})
        r = c.getresponse()
        body = r.read()
        c.close()
        return r.status, body

    def test_host_check(self):
        for host in ("evil.example", "localhost.evil.example", "127.0.0.1.evil.example", ""):
            self.assertEqual(self.get(host)[0], 403, host)
        status, body = self.get(f"localhost:{self.port}")
        self.assertEqual((status, json.loads(body)["session"]), (200, "s1"))

    def post(self, path, body, **headers):
        c = HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST", path, json.dumps(body), headers)
        r = c.getresponse()
        answer = r.read()
        c.close()
        return r.status, answer

    def test_only_the_office_page_can_give_orders(self):
        class Fake:
            jobs, projects, sent = {}, [], []
            def send(self, text, sid=None, folder=None, to=None):
                self.sent.append(text)
                return "new-id"
        self.addCleanup(setattr, server.Handler, "studio", None)
        server.Handler.studio = fake = Fake()
        own = f"http://localhost:{self.port}"
        for headers in ({}, {"X-Office": "1"}, {"Origin": own}, {"X-Office": "1", "Origin": "https://evil.example"},
                        {"X-Office": "1", "Origin": f"http://localhost:{self.port + 1}"},
                        {"X-Office": "1", "Origin": own, "Host": "evil.example"}):
            self.assertEqual(self.post("/api/task", {"text": "x"}, **headers)[0], 403, headers)
        self.assertEqual(fake.sent, [])
        good = {"X-Office": "1", "Origin": own}
        self.assertEqual(self.post("/api/task", {"text": "x"}, **good)[0], 200)
        self.assertEqual(self.post("/api/task", ["x"], **good)[0], 400)
        self.assertEqual(self.post("/api/nothing", {}, **good)[0], 400)

    def test_images_and_sounds_are_shown_only_from_the_project(self):
        self.addCleanup(setattr, server.Handler, "studio", None)
        game = server.PROJECTS / "game"
        (game / "art").mkdir(parents=True)
        for name in ("art/gem.png", "art/coin.mp3", "art/notes.txt"):
            (game / name).write_bytes(b"data")
        (server.PROJECTS / "secret.png").write_bytes(b"secret")

        class Fake:
            jobs, projects = {}, [{"id": "p1", "title": "x", "at": 0, "folder": str(game)}]
        server.Handler.studio = Fake()
        status, body = self.get("localhost", url="/api/work?session=p1")
        self.assertEqual((status, {(m["name"], m["kind"]) for m in json.loads(body)["media"]}),
                         (200, {("art/gem.png", "image"), ("art/coin.mp3", "audio")}))
        self.assertEqual(self.get("localhost", url="/api/media?session=p1&file=art/gem.png"), (200, b"data"))
        for bad in ("p1&file=../secret.png", "p1&file=art/notes.txt", "p2&file=art/gem.png", "p1&file=", "p1&file=" + str(server.PROJECTS / "secret.png")):
            self.assertEqual(self.get("localhost", url="/api/media?session=" + bad.replace("\\", "%5C").replace(" ", "%20"))[0], 404, bad)

    # Bugs found by QA, now fixed.
    def test_head_skips_host_check(self):
        self.assertEqual(self.get("evil.example", "HEAD", "/")[0], 403)

    def test_non_object_line_breaks_state(self):
        write(self.main, say("m1"), '["cwd"]')
        self.assertEqual(self.get("localhost")[0], 200)

    def test_non_object_meta_breaks_state(self):
        self.agent("a", [], say("x"))
        self.assertEqual(self.get("localhost")[0], 200)


class FixedBugs(Base):
    def test_reread_after_another_agents_edit(self):
        first, edit, last = say("m1", use("c1")), say("x", use("e1", "Edit")), say("m2", use("c2"))
        write(self.main, first, last)
        self.agent("a", {"agentType": "kai"}, edit)
        self.assertEqual(self.boss()["repeated"], 0)

    def test_handing_in_a_report_finishes_the_job(self):
        write(self.main, say("m1"))
        self.agent("a", {"description": "Echo: chime"}, say("x", use("h1", "SubagentHandback"), stop="tool_use"), result("h1"))
        echo = self.people()["echo"]
        self.assertEqual((echo["state"], echo["actions"]), ("done", 0))


class Notes(Base):
    def setUp(self):
        super().setUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name) / "My Game_1.1 _F"
        self.folder.mkdir()
        self.studio = studio.Studio(data=Path(tmp.name) / "data", root=Path(tmp.name) / "root")

    def team(self):
        return json.loads(Path(self.studio.team_file(self.folder)).read_text("utf-8"))

    def test_notes_reach_the_manager_and_every_worker_next_time(self):
        self.assertIn("There are none yet", self.studio.rules(self.folder))
        job = studio.Job("x")
        job.on_notes = lambda text: self.studio.save_notes(self.folder, text)
        job.keep_notes(say("m1", {"type": "text", "text": "Done.\n<project-notes>\nMade in Flutter é\n</project-notes>"}))
        self.assertIn("Made in Flutter é", self.studio.rules(self.folder))
        self.assertTrue(all("Made in Flutter é" in a["prompt"] for a in self.team().values()))
        self.assertEqual(list(self.folder.iterdir()), [])      # nothing is added to the project

    def test_projects_with_the_same_name_keep_their_own_notes(self):
        self.studio.save_notes(self.folder, "first")
        self.assertEqual(self.studio.read_notes(self.folder.parent / "b" / self.folder.name), "")

    def test_messages_without_notes_change_nothing(self):
        job = studio.Job("x")
        job.on_notes = self.fail
        job.keep_notes(say("m1", use("c1"), {"type": "text", "text": "<project-notes> </project-notes>"}))

    def test_notes_are_hidden_from_the_chat(self):
        write(self.main, say("m1", {"type": "text", "text": "Done.\n<project-notes>\nsecret map\n</project-notes>"}))
        self.assertEqual([m["text"] for m in server.state("")["chat"]], ["Done."])

    def test_skills_are_found_from_any_project(self):
        used = 0
        for agent in json.loads(Path(self.studio.team_file(self.folder)).read_text("utf-8")).values():
            self.assertNotIn("{office}/", agent["prompt"])
            for path in re.findall(r"`([^`]+/office/skills/[^`]+)`", agent["prompt"]):
                self.assertTrue(Path(path).is_file(), path)
                used += 1
        self.assertGreater(used, 0)

    def test_everyone_on_the_team_has_instructions(self):
        self.assertEqual(set(self.team()), {p["id"] for p in server.TEAM[1:]})


class Direct(Base):
    """Talking to people directly, live screens and rewards."""

    def setUp(self):
        super().setUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.studio = studio.Studio(data=Path(tmp.name) / "data")
        self.studio.projects = [{"id": "s1", "title": "Game", "at": 1, "folder": "", "people": {"kai": "k1"}}]
        write(self.main, say("m1", {"type": "text", "text": "Hello."}, stop="end_turn"))
        self.kai = self.main.parent / "k1.jsonl"

    def look(self, wanted="s1"):
        s = server.state(wanted, self.studio)
        return s, {p["id"]: p for p in s["people"]}

    def test_a_direct_talk_is_part_of_its_project(self):
        write(self.kai, {"type": "user", "timestamp": "2025-12-24T10:00:00Z", "message": {"content": "Fix the jump"}},
              say("m2", {"type": "text", "text": "Looking first."}, use("c1")), result("c1"), say("m3", {"type": "text", "text": "Fixed."}, stop="end_turn"))
        s, people = self.look()
        self.assertEqual([(m["who"], m.get("to"), m["text"]) for m in s["chat"] if m["job"] == "k1"], [("ceo", "kai", "Fix the jump"), ("kai", None, "Fixed.")])
        self.assertEqual((people["kai"]["state"], people["kai"]["task"], people["kai"]["runs"]), ("done", "Fix the jump", 1))
        self.assertNotIn("k1", [x["id"] for x in s["sessions"]])

    def test_a_project_can_start_with_one_person(self):
        self.main.unlink()
        write(self.kai, say("m2", {"type": "text", "text": "Hi."}, stop="end_turn"))
        s, _ = self.look()
        self.assertEqual((s["session"], [m["who"] for m in s["chat"]], s["running"]), ("s1", ["kai"], False))

    def test_messages_in_line_are_shown_at_once_and_only_once(self):
        add(self.main, {"type": "queue-operation", "operation": "enqueue", "timestamp": "2026-12-24T10:00:00Z", "content": "Add a shop"})
        chat = self.look()[0]["chat"]
        self.assertEqual([(m["text"], m.get("waiting")) for m in chat if m["who"] == "ceo"], [("Add a shop", True)])
        add(self.main, {"type": "queue-operation", "operation": "remove", "content": "Add a shop"},
              {"type": "user", "timestamp": "2026-12-24T10:00:05Z", "message": {"content": "Add a shop"}})
        chat = self.look()[0]["chat"]
        self.assertEqual([(m["text"], m.get("waiting")) for m in chat if m["who"] == "ceo"], [("Add a shop", False)])

    def test_the_screen_shows_real_work_but_not_private_files(self):
        self.assertEqual(server.screen_for("Bash", {"command": "ls", "description": "List"})["lines"], ["$ ls"])
        for name in ("C:\\\\game\\\\.env", "/a/client_secret.json", "/a/upload.keystore"):
            self.assertNotIn("abc", json.dumps(server.screen_for("Write", {"file_path": name, "content": "abc"})))
        block = {"type": "tool_use", "id": "c9", "name": "Read", "input": {"file_path": "/a/.env"}}
        write(self.main, say("m5", block), {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "c9", "content": "1\tKEY=abc"}]}})
        self.assertNotIn("KEY=abc", json.dumps(self.look()[1]["manager"]["screen"]))

    def test_stars_count_a_job_once_and_not_a_chat(self):
        write(self.kai, say("m2", {"type": "text", "text": "Hi."}, stop="end_turn"))
        self.assertEqual(self.look()[1]["kai"]["rewards"]["stars"], 0)
        add(self.kai, say("m3", use("c1")), result("c1"), say("m4", {"type": "text", "text": "Done."}, stop="end_turn"))
        self.look(); self.look()
        self.assertEqual(self.look()[1]["kai"]["rewards"]["stars"], 1)
        self.assertEqual(studio.Rewards(self.studio.rewards.file).of("kai")["stars"], 1)      # kept after a restart

    def test_the_ceos_words_reach_the_next_job(self):
        self.studio.feedback("s1", "kai", True, "clean code", "jump")
        self.studio.feedback("s1", "kai", False, "test on a phone", "")
        with self.assertRaises(ValueError):
            self.studio.feedback("s1", "kai", False, " ", "")
        with self.assertRaises(ValueError):
            self.studio.feedback("s1", "../x", True, "", "")
        team = json.loads(Path(self.studio.team_file(self.studio.root)).read_text("utf-8"))
        self.assertIn("clean code", team["kai"]["prompt"])
        self.assertIn("test on a phone", team["kai"]["prompt"])
        self.assertNotIn("clean code", team["nova"]["prompt"])
        self.assertEqual({i for i, a in team.items() if a.get("background")}, {"cleo", "max", "sage", *studio.HEADS})
        self.assertEqual(self.studio.rewards.of("kai")["stars"], 3)

    def test_a_stopped_worker_does_not_keep_looking_busy(self):
        self.agent("a1", {"description": "Kai: jump"}, say("m9", use("c1")))
        job = self.studio.jobs["s1"] = studio.Job("s1")
        job.alive = lambda: True
        job.tasks = {"a1"}
        s, people = self.look()
        self.assertEqual((people["kai"]["state"], s["running"], s["busyJobs"], s["sessions"][0]["busy"]), ("working", True, ["s1"], True))
        sent = []
        job.control = lambda **r: sent.append(r)
        self.studio.exe = None
        handler = server.Handler.__new__(server.Handler)
        handler.studio = self.studio
        handler.stop("s1", "nova", None)
        self.assertEqual(sent, [])
        handler.stop("s1", "kai", None)
        self.assertEqual(sent, [{"subtype": "stop_task", "task_id": "a1"}])
        s, people = self.look()
        self.assertEqual((people["kai"]["state"], s["running"], s["busyJobs"]), ("stopped", False, []))

    def test_a_head_hands_out_work_and_stops_with_their_people(self):
        self.agent("h1", {"agentType": "kai", "description": "Kai: shop"}, say("m9", use("c1", "Agent")))
        self.agent("w1", {"agentType": "nova", "description": "Nova: shop screen", "parentAgentId": "h1"}, say("m8", use("c1")))
        self.agent("o1", {"agentType": "iris", "description": "Iris: icons"}, say("m7", use("c1")))
        job = self.studio.jobs["s1"] = studio.Job("s1")
        job.alive, job.tasks, sent = lambda: True, {"h1", "w1", "o1"}, []
        job.control = lambda **r: sent.append(r["task_id"])
        _, people = self.look()
        self.assertEqual([people[i]["state"] for i in ("kai", "nova", "iris")], ["working"] * 3)
        handler = server.Handler.__new__(server.Handler)
        handler.studio = self.studio
        handler.stop("s1", "kai", None)
        self.assertEqual(sent, ["h1", "w1"])
        _, people = self.look()
        self.assertEqual([people[i]["state"] for i in ("kai", "nova", "iris")], ["stopped", "stopped", "working"])

    def test_people_a_head_called_in_a_direct_talk_are_shown_and_stop_too(self):
        write(self.kai, say("m2", use("c1", "Agent")), result("c1"), say("m3", {"type": "text", "text": "Nova is on it."}, stop="end_turn"))
        helper = self.kai.parent / "k1" / "subagents" / "agent-n1.jsonl"
        write(helper, say("m4", use("c1")))
        helper.with_suffix(".meta.json").write_text(json.dumps({"agentType": "nova", "description": "Nova: menu"}), "utf-8")
        talk, sent = studio.Job("k1", "kai"), []
        self.studio.jobs["k1"], talk.alive, talk.tasks, talk.control = talk, lambda: True, {"n1"}, lambda **r: sent.append(r["task_id"])
        s, people = self.look()
        self.assertEqual((people["nova"]["state"], people["kai"]["doing"], s["running"], people["kai"]["rewards"]["stars"]), ("working", "Waiting for the team", True, 0))
        handler = server.Handler.__new__(server.Handler)
        handler.studio = self.studio
        handler.stop("s1", "kai", None)
        self.assertEqual(sent, ["n1"])

    def test_only_heads_can_hand_out_work_and_only_to_their_own_team(self):
        team = json.loads(Path(self.studio.team_file(self.studio.root)).read_text("utf-8"))
        self.assertEqual({i for i, a in team.items() if "Agent" not in a["disallowedTools"]}, set(studio.HEADS))
        self.assertIn("Otto (`otto`)", team["iris"]["prompt"])
        self.assertNotIn("Nova (`nova`)", team["iris"]["prompt"])
        self.assertIn("`run_in_background` is always false", team["iris"]["prompt"])
        direct = json.loads(Path(self.studio.team_file(self.studio.root, "iris")).read_text("utf-8"))
        self.assertIn("`run_in_background` is true", direct["iris"]["prompt"])
        self.assertIn("always false", direct["kai"]["prompt"])
        self.assertEqual({t["zone"] for t in server.TEAM if t["id"] != "manager"} - {"lead"}, {t["zone"] for t in server.TEAM if t.get("head")})

    def test_quality_examples_reach_only_the_one_they_are_for(self):
        place = self.studio.file.parent / "examples" / "otto"
        place.mkdir(parents=True)
        (place / "car.jpg").write_bytes(b"x")
        team = json.loads(Path(self.studio.team_file(self.studio.root)).read_text("utf-8"))
        self.assertIn("car.jpg", team["otto"]["prompt"])
        self.assertNotIn("car.jpg", team["milo"]["prompt"])
        self.assertIn("Otto sees them", self.studio.examples("manager"))

    def test_only_real_people_can_be_written_to(self):
        for name in ("nobody", "../kai", "Kai/../kai"):
            with self.assertRaises(ValueError):
                self.studio.send("hi", "s1", None, name)


class Autopilot(Base):
    """Cleo writes the next prompts, but never speaks for the CEO."""

    def setUp(self):
        super().setUp()
        self.studio = studio.Studio(exe="claude", data=server.PROJECTS / "data", env={})
        self.project = {"id": "s1", "title": "Racing", "at": 1, "folder": "", "manager": True}
        self.studio.projects = [self.project]
        self.job = self.studio.jobs["s1"] = studio.Job("s1")
        self.job.last, self.job.report = 0, "The menu works. The jump was not tested."
        self.told = []
        self.studio.send = lambda text, sid, note="": self.told.append((text, note))
        fly, pilot.Pilot.fly = pilot.Pilot.fly, lambda self: None
        self.addCleanup(setattr, pilot.Pilot, "fly", fly)

    def on(self, choice='{"action":"send","text":"Test the jump","why":"Not tested yet"}', steps=3):
        self.studio.autopilot("s1", True, steps, "Make a fun racing game")
        self.pilot = self.studio.pilots["s1"]
        self.pilot.think = lambda jobs: pilot.read_choice(choice)
        return self.pilot

    def test_it_gives_the_next_task_and_stops_after_the_last_step(self):
        self.on()
        for _ in range(5):
            self.pilot.on() and self.pilot.tick()
        self.assertEqual(len(self.told), 3)
        self.assertTrue(self.told[0][0].startswith(pilot.MARK + "Test the jump"))
        self.assertIn("not the CEO's approval", self.told[0][1])
        self.assertEqual(self.project["pilot"]["state"], "done")

    def test_it_waits_for_work_and_for_answers(self):
        self.on()
        for change in ({"running": True}, {"tasks": {"a"}}, {"pending": {"r": {}}}, {"last": time.time()}):
            before = {k: getattr(self.job, k) for k in change}
            self.job.__dict__.update(change)
            self.pilot.tick()
            self.job.__dict__.update(before)
        self.assertEqual(self.told, [])

    def test_slow_work_is_hurried_twice_at_most(self):
        self.on()
        self.job.tasks = {"a"}
        self.pilot.tick()
        for _ in range(5):
            self.pilot.sent = time.time() - 3600
            self.pilot.tick()
        self.assertEqual(len(self.told), 2)
        self.assertIn("60 minutes", self.told[0][0])
        self.assertEqual(self.project["pilot"]["used"], 0)

    def test_stop_errors_and_questions_pause_it(self):
        self.on()
        self.studio.ground("s1", "You pressed stop.")
        self.assertEqual((self.project["pilot"]["state"], self.pilot.on()), ("paused", False))
        self.on()
        self.job.error = "You've hit your limit"
        self.pilot.tick()
        self.assertEqual(self.project["pilot"]["why"], "You've hit your limit")
        self.on('{"action":"ask","why":"Which store?"}').tick()
        self.assertEqual((self.job.error, self.project["pilot"]["state"], self.project["pilot"]["why"]), ("", "paused", "Which store?"))
        self.assertEqual(self.told, [])

    def test_an_answer_that_comes_too_late_is_not_sent(self):
        self.on()
        self.pilot.think = lambda jobs: self.job.__dict__.update(running=True) or {"action": "send", "text": "x", "why": ""}
        self.pilot.tick()
        self.assertEqual((self.told, self.project["pilot"]["used"]), ([], 0))

    def test_it_is_off_after_a_restart_and_more_steps_add_up(self):
        self.on().tick()
        again = studio.Studio(exe="claude", data=server.PROJECTS / "data", env={})
        self.assertEqual((again.projects[0]["pilot"]["state"], again.pilots), ("paused", {}))
        self.studio.autopilot("s1", True, 5)
        self.assertEqual((self.project["pilot"]["steps"], self.project["pilot"]["used"]), (6, 1))

    def test_only_a_usable_answer_counts(self):
        for bad in ("", "Sure!", "[1]", '{"action":"delete"}', '{"action":"send","text":""}'):
            self.assertIsNone(pilot.read_choice(bad))
        self.assertEqual(pilot.read_choice('Here: {"action":"done","why":"ok"}')["why"], "ok")


if __name__ == "__main__":
    unittest.main()

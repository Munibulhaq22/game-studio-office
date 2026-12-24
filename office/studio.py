"""Starts Claude for the office and carries messages, questions and approvals.

Each project is one Claude session running in a folder the user picked, or in the
studio folder for new work. Claude is the normal program with the user's own
login; the office never sees a password.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

from pilot import STEPS, Pilot

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = HERE / "data"
WINDOWS = os.name == "nt"
IDLE_CLOSE = 30 * 60
# "none" uses the same safety check as "auto", and never passes a question on to the CEO
MODES = {"every": "manual", "ask": "acceptEdits", "auto": "auto", "none": "auto"}
DECIDE = ("The CEO chose not to be asked. You are the manager: pick the best option yourself, carry on,"
          " and say what you chose in your report.")
# tools the workers never need: leaving them out makes every start cheaper, and nobody hires helpers of their own
UNUSED = """Agent Workflow Artifact ArtifactComments ArtifactData ArtifactCheck AskUserQuestion ScheduleWakeup CronCreate CronDelete
CronList EnterPlanMode ExitPlanMode EnterWorktree ExitWorktree NotebookEdit RemoteTrigger PushNotification Monitor SendUserFile
ReportFindings ListAgents SendMessage ShareOnboardingGuide SearchPlugins SuggestPluginInstall SuggestSkills ListPlugins ListSkills
SearchSkills""".split()
TEAM = json.loads((HERE / "team.json").read_text("utf-8"))
HEADS = {t["id"]: t["head"] for t in TEAM if t.get("head")}      # who leads which team
NOTES = re.compile(r"<project-notes>(.*?)</project-notes>", re.S)
SKIP = ("This needs the CEO, who chose not to be asked. Reach the goal in a safer way, or leave this step out"
        " and list it in your report under \"Needs you\". Do not try to get around this.")
DEFAULTS = {"gemini": "", "elevenlabs": "", "chrome": False, "browser": "", "mode": "ask", "speed": "normal"}
# how long Claude thinks before it acts: (manager, workers); None leaves it to Claude
SPEEDS = {"quick": ("low", "low"), "normal": ("low", "medium"), "careful": (None, None)}
FAST = """

## Work fast

- Match the effort to the task: a question or a small fix needs a few steps, not a full study. Stop as soon as what was asked is done and checked.
- Do things that don't depend on each other in one step: read several files at once, run several searches at once.
- Search only the source folders. Never search or list Library, Temp, Logs, obj, Builds, build, .git or node_modules: that can hang for minutes. In a Unity project use Assets, Packages and ProjectSettings.
- Give a command that could hang a timeout."""
LEAD = """

## You lead the {team} team

Work for the whole team comes to you. Your people:
{people}

- A job for one person: do it yourself when it is your own craft or small, otherwise give it to the one whose craft it is. Split only what is really separate. Every person you call costs about 25,000 tokens just to start.
- Hand out with the Agent tool: `subagent_type` is the id, `description` starts with the name ("{example}: short job"), {wait}
- They see nothing but your brief: the goal, the exact files to read, the files they own, numbers, limits, and what done looks like. Pass on exact prompts, sizes and reference pictures unchanged, and the line "Images and sounds:" with their share of the credits.
- Two people never own the same file.
- Check their work yourself: open the file, look at the picture, run it. If it is not good enough, send it back once with what exactly is wrong. Say in your report who did what.
- You can't give work to other teams. If you need something from them, say what in your report."""
WAIT = ("and `run_in_background` is always false, so you get their report before you write yours. Calls in one message run at"
        " the same time: do that with parts that don't depend on each other.")
TALK = ("and `run_in_background` is true. Tell the CEO in one line who is on it and end your turn, so they can write to you"
        " meanwhile. You are called again when each one reports.")
DIRECT = """The CEO is talking to you directly in the office page, without the manager. You are {name}, not the manager, also if a CLAUDE.md says so to its reader{hands}.
- {do}, then answer the CEO in plain, short words: what you did, where it is, and what is left. They read it in a narrow chat panel, so avoid tables.
- A question or a chat gets a direct answer, without touching files.
- Colleagues may be working in the same folder right now. Change only the files your task needs, read a file again right before you edit it, and never undo a change you did not make.
- Work that is already there belongs to the CEO: never delete, reset or overwrite uncommitted work, and commit or push only when they ask.
- Images are made in Gemini and sounds in ElevenLabs, in the CEO's browser. Download or spend credits only when a line "Images and sounds:" in the CEO's message allows it, up to its limit.
"""


def find_claude():
    found = shutil.which("claude")
    if found:
        return found
    spots = [(Path.home() / ".local/bin", "claude.exe"), (Path.home() / ".local/bin", "claude")]
    for name in ("LOCALAPPDATA", "APPDATA"):
        base = os.environ.get(name)
        if base:
            spots += [(Path(base), "Claude-Data/*/claude-code/*/*/claude.exe"),
                      (Path(base), "Claude/claude-code/*/claude.exe"),
                      (Path(base), "Packages/Claude_*/LocalCache/*/Claude*/**/claude-code/**/claude.exe")]
    hits = [p for base, pattern in spots if base.is_dir() for p in base.glob(pattern)]
    return str(max(hits, key=lambda p: p.stat().st_mtime)) if hits else None


def clean_env():
    """When the office itself was started by Claude, don't pass on that session's identity."""
    env = dict(os.environ)
    if "CLAUDECODE" in env:
        env = {k: v for k, v in env.items()
               if k == "CLAUDE_CONFIG_DIR" or not k.startswith(("CLAUDE", "ANTHROPIC"))}
    return env


def pick_folder():
    """Show the normal folder window on this PC. Returns "" when it is closed."""
    script = ("import tkinter as t; from tkinter import filedialog as f; r=t.Tk(); r.withdraw();"
              "r.attributes('-topmost',True); print(f.askdirectory(parent=r,title='Choose a project folder',mustexist=True))")
    done = subprocess.run([sys.executable, "-X", "utf8", "-c", script], capture_output=True, text=True, encoding="utf-8",
                          creationflags=subprocess.CREATE_NO_WINDOW if WINDOWS else 0)
    if done.returncode:
        raise ValueError("The folder window could not open.")
    return str(Path(done.stdout.strip())) if done.stdout.strip() else ""


def check_folder(folder):
    path = Path(str(folder))
    if not path.is_absolute() or not path.is_dir():
        raise ValueError("That folder was not found on this PC.")
    path = path.resolve()
    if path == Path(path.anchor) or path == Path.home().resolve():
        raise ValueError("Choose one project's folder, not a whole drive or your whole user folder.")
    return path


class Job:
    """One project's Claude process."""

    def __init__(self, sid, who="manager"):
        self.sid = sid
        self.who = who          # the manager, or the person the CEO talks to directly
        self.proc = None
        self.running = False
        self.tasks = set()      # people the manager has at work right now, by agent id
        self.halted = False     # the CEO pressed stop, so an unfinished answer is no error
        self.error = ""
        self.pending = {}       # request id -> what Claude wants to do
        self.sent = []          # messages from the CEO, shown until the log has them
        self.quiet = False      # the CEO chose not to be asked
        self.skipped = []       # what was left out because of that
        self.report, self.reported = "", 0.0      # the last finished answer, and when
        self.on_notes = None    # keeps what the manager learned about the project
        self.last = time.time()
        self.lock = threading.Lock()

    def alive(self):
        return self.proc is not None and self.proc.poll() is None

    def write(self, message):
        with self.lock:
            self.proc.stdin.write(json.dumps(message) + "\n")
            self.proc.stdin.flush()

    def say(self, text, note=""):
        """Pass on a message. The note is for Claude only; the page leaves it out."""
        self.error, self.running, self.halted, self.last = "", True, False, time.time()
        self.sent.append({"who": "ceo", "text": text, "at": time.time()})
        self.write({"type": "user", "message": {"role": "user", "content": text + (f"\n\n<office>{note}</office>" if note else "")}})

    def listen(self, proc):
        for line in proc.stdout:
            self.last = time.time()
            try:
                event = json.loads(line)
            except ValueError:
                continue
            kind = event.get("type")
            if kind == "control_request" and event.get("request", {}).get("subtype") == "can_use_tool":
                if self.quiet:
                    self.decline(event["request_id"], event["request"])
                else:
                    self.pending[event["request_id"]] = event["request"]
            elif kind == "control_cancel_request":
                self.pending.pop(event.get("request_id"), None)
            elif kind == "assistant" and not event.get("parent_tool_use_id"):
                self.running = True
                self.keep_notes(event)
            elif kind == "system" and event.get("subtype") == "task_started":
                self.tasks.add(event.get("task_id"))
            elif kind == "system" and event.get("subtype") == "task_notification":
                self.tasks.discard(event.get("task_id"))
            elif kind == "result":
                self.note_blocked(event.get("permission_denials"))
                self.running = False
                self.report, self.reported = NOTES.sub("", str(event.get("result") or "")).strip() or self.report, time.time()
                if event.get("is_error") and not self.halted:
                    self.error = str(event.get("result") or "Claude stopped with an error.")[:500]
        problem = proc.stderr.read().strip()
        if proc is self.proc:
            if self.running and not self.error and not self.halted:
                self.error = problem[-500:] or "Claude stopped before finishing."
            self.running = False
            self.tasks.clear()
            self.pending.clear()

    def keep_notes(self, event):
        for block in event.get("message", {}).get("content") or []:
            found = NOTES.findall(block.get("text") or "") if isinstance(block, dict) else []
            if found and found[-1].strip() and self.on_notes:
                self.on_notes(found[-1].strip())

    def note_blocked(self, denials):
        """List what the safety check blocked by itself, once per step."""
        if not self.quiet:
            return
        seen = {r.get("tool_use_id") for r in self.skipped}
        for d in denials or []:
            if d.get("tool_name") != "AskUserQuestion" and d.get("tool_use_id") not in seen:
                self.skipped.append({"tool_name": d.get("tool_name"), "input": d.get("tool_input") or {},
                                     "tool_use_id": d.get("tool_use_id")})

    def decline(self, request_id, request):
        """Nobody is asked: questions go back to the manager, risky steps are left out and listed."""
        question = request.get("tool_name") == "AskUserQuestion"
        if not question:
            self.skipped.append(request)
        self.reply(request_id, {"behavior": "deny", "message": DECIDE if question else SKIP})

    def reply(self, request_id, response):
        self.last = time.time()
        self.write({"type": "control_response", "response": {
            "subtype": "success", "request_id": request_id, "response": response}})

    def set_mode(self, mode):
        """Change how much this project asks, also while it is working."""
        self.quiet = mode == "none"
        if self.alive():
            self.write({"type": "control_request", "request_id": str(uuid.uuid4()),
                        "request": {"subtype": "set_permission_mode", "mode": MODES[mode]}})

    def answer(self, request_id, choice, answers=None):
        request = self.pending.pop(request_id, None)
        if request is None or not self.alive():
            return False
        if choice == "deny":
            reply = {"behavior": "deny", "message": "The CEO said no. Find another way or ask what they want instead."}
        else:
            given = request.get("input") or {}
            if request.get("tool_name") == "AskUserQuestion":
                given = {**given, "answers": answers or {}}
            reply = {"behavior": "allow", "updatedInput": given}
            if choice == "always":
                reply["updatedPermissions"] = [{**s, "destination": "session"}
                                               for s in request.get("permission_suggestions") or []]
        self.reply(request_id, reply)
        return True

    def rest(self):
        """Close when idle. The next message starts it again with the latest instructions."""
        if self.alive() and not self.running and not self.pending and not self.tasks:
            self.proc.stdin.close()      # it ends by itself when nothing more can come
            self.proc = None

    def control(self, **request):
        self.write({"type": "control_request", "request_id": str(uuid.uuid4()), "request": request})

    def halt(self):
        """Stop the answer being written now. People already at work for the manager carry on."""
        if not self.alive() or not self.running:
            return
        self.halted = True
        self.pending.clear()
        self.control(subtype="interrupt")
        threading.Timer(4, lambda: self.halted and self.running and self.stop()).start()      # it did not listen

    def halt_worker(self, agent):
        if self.alive() and agent in self.tasks:
            self.control(subtype="stop_task", task_id=agent)
            self.tasks.discard(agent)

    def stop(self):
        self.halted = True
        self.tasks.clear()
        if self.alive():
            self.error, self.running = "", False
            if WINDOWS:      # also ends commands Claude started
                subprocess.run(["taskkill", "/PID", str(self.proc.pid), "/T", "/F"], capture_output=True)
            else:
                self.proc.kill()
        self.pending.clear()


class Rewards:
    """Stars for good work, and what the CEO said about it. People read the CEO's words before their next job."""

    def __init__(self, file):
        self.file, self.lock = Path(file), threading.Lock()
        try:
            saved = json.loads(self.file.read_text("utf-8"))
        except (OSError, ValueError):
            saved = {}
        self.people, self.counted = saved.get("people", {}), set(saved.get("counted", []))

    def of(self, who):
        return {"stars": 0, "jobs": 0, "praise": 0, "notes": [], **self.people.get(who, {})}

    def save(self):
        self.file.parent.mkdir(parents=True, exist_ok=True)
        temp = self.file.with_suffix(".tmp")
        temp.write_text(json.dumps({"people": self.people, "counted": sorted(self.counted)}, indent=1, ensure_ascii=False), "utf-8")
        temp.replace(self.file)

    def finished(self, who, job, clean):
        """One star for a finished job without much waste. Every job counts once."""
        with self.lock:
            if job in self.counted:
                return
            self.counted.add(job)
            mine = self.of(who)
            self.people[who] = {**mine, "jobs": mine["jobs"] + 1, "stars": mine["stars"] + bool(clean)}
            self.save()

    def judge(self, who, good, text, task):
        if not (ROOT / ".claude/agents" / f"{who}.md").is_file():
            raise ValueError("Nobody with that name works here.")
        if not good and not text:
            raise ValueError("Write what should be better, so they can learn from it.")
        with self.lock:
            mine = self.of(who)
            note = {"good": good, "text": text, "task": task, "at": time.time()}
            self.people[who] = {**mine, "stars": mine["stars"] + 3 * good, "praise": mine["praise"] + good, "notes": [*mine["notes"], note][-12:]}
            self.save()

    def lessons(self, who):
        notes = self.of(who)["notes"][-8:]
        if not notes:
            return ""
        line = lambda n: "- " + ("Liked" if n["good"] else "Wants better") + (f" (job: {n['task']})" if n["task"] else "") + (f": {n['text']}" if n["text"] else "")
        return "\n\n## What the CEO said about your earlier work\n\nKeep doing what they liked, and don't repeat what they didn't.\n\n" + "\n".join(map(line, notes))


class Studio:
    def __init__(self, exe=None, data=DATA, root=ROOT, env=None):
        self.exe = exe or find_claude()
        self.rewards = Rewards(Path(data) / "rewards.json")
        self.file, self.root, self.env = Path(data) / "studio.json", Path(root), env or clean_env()
        self.jobs = {}
        self.lock = threading.Lock()
        self.login = {"known": False, "ok": False, "email": ""}
        self.checked = 0.0
        self.signing_in = 0.0
        saved = {}
        try:
            saved = json.loads(self.file.read_text("utf-8"))
        except (OSError, ValueError):
            pass
        self.settings = {**DEFAULTS, **{k: v for k, v in saved.get("settings", {}).items() if k in DEFAULTS}}
        self.projects = saved.get("projects", [])
        self.pilots = {}
        for project in self.projects:      # it never starts working by itself when the office opens
            if project.get("pilot", {}).get("state") == "on":
                project["pilot"].update(state="paused", why="The office was closed.")

    def save(self):
        self.file.parent.mkdir(parents=True, exist_ok=True)
        temp = self.file.with_suffix(".tmp")
        temp.write_text(json.dumps({"settings": self.settings, "projects": self.projects}, indent=2), "utf-8")
        temp.replace(self.file)

    def configure(self, changes):
        for key in ("gemini", "elevenlabs"):
            if key in changes:
                self.settings[key] = " ".join(str(changes[key]).split())[:200]
        if "chrome" in changes:
            self.settings["chrome"] = changes["chrome"] is True
        if changes.get("speed") in SPEEDS:
            self.settings["speed"] = changes["speed"]
        if changes.get("mode") in MODES:
            self.settings["mode"] = changes["mode"]
            for job in list(self.jobs.values()):
                try:
                    job.set_mode(changes["mode"])
                except OSError:      # it closed at this very moment and will start with the new setting
                    pass
        self.save()

    # ----- signing in to Claude -----
    def check_login(self):
        """Ask Claude whether it is signed in, in the background and not too often."""
        wait = 3 if time.time() - self.signing_in < 300 and not self.login["ok"] else 60
        if self.exe and time.time() - self.checked > wait:
            self.checked = time.time()
            threading.Thread(target=self._check, daemon=True).start()

    def _check(self):
        try:
            out = subprocess.run([self.exe, "auth", "status"], capture_output=True, text=True, encoding="utf-8",
                                 env=self.env, timeout=30, creationflags=subprocess.CREATE_NO_WINDOW if WINDOWS else 0).stdout
            status = json.loads(out)
            self.login = {"known": True, "ok": bool(status.get("loggedIn")), "email": status.get("email") or ""}
        except (OSError, ValueError, subprocess.SubprocessError):
            self.login = {"known": True, "ok": False, "email": ""}

    def sign_in(self):
        """Open Claude's own sign-in. It uses the browser, and the user completes it there."""
        if not self.exe:
            raise ValueError("Claude was not found on this computer.")
        subprocess.Popen([self.exe, "auth", "login"], env=self.env,
                         creationflags=subprocess.CREATE_NEW_CONSOLE if WINDOWS else 0)
        self.signing_in = time.time()

    # ----- projects -----
    def notes_file(self, folder):
        """Where the notes about one project live: with the office, never in the project."""
        key = hashlib.sha1(str(folder).lower().encode()).hexdigest()[:8]
        return self.file.parent / "notes" / (re.sub(r"[^\w-]+", "-", Path(folder).name)[:40] + "-" + key + ".md")

    def read_notes(self, folder):
        try:
            return self.notes_file(folder).read_text("utf-8").strip()
        except (OSError, ValueError):
            return ""

    def save_notes(self, folder, text):
        target = self.notes_file(folder)
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_suffix(".tmp")
        temp.write_text(f"Project: {folder}\nWritten: {time.strftime('%Y-%m-%d')}\n\n{text[:8000]}\n", "utf-8")
        temp.replace(target)

    def examples(self, who):
        """Pictures the CEO gave as the quality to reach, from data/examples/<id>. They stay on this PC."""
        place = self.file.parent.resolve() / "examples" / who
        found = sorted(p for p in place.glob("*") if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"))[:4] if place.is_dir() else []
        if who == "manager":
            have = [t["name"] for t in TEAM if t["id"] != "manager" and self.examples(t["id"])]
            return (" The CEO already gave example pictures of the quality they want. " + " and ".join(have) + " sees them before"
                    " every job, so don't look for them or ask for them.") if have else ""
        return ("\n\n## The quality the CEO wants\n\nLook at these pictures before you start. They show the level of detail and finish to"
                " reach, not a design to copy:\n" + "\n".join(f"- {p}" for p in found)) if found else ""

    def leading(self, who, direct):
        """What a head of a team needs to hand out work."""
        people = [t for t in TEAM if who in HEADS and t["zone"] == next(h["zone"] for h in TEAM if h["id"] == who) and t["id"] != who]
        return LEAD.format(team=HEADS[who], people="\n".join(f"- {t['name']} (`{t['id']}`), {t['role']}" for t in people),
                           example=people[0]["name"], wait=TALK if direct else WAIT) if people else ""

    def team_file(self, folder, who="manager"):
        """The team as Claude's --agents option wants it, so they can work in any folder and know the project."""
        notes = self.read_notes(folder)
        agents = {}
        for file in sorted((ROOT / ".claude/agents").glob("*.md")):
            _, head, prompt = file.read_text("utf-8").split("---\n", 2)
            agent = dict(line.split(": ", 1) for line in head.strip().splitlines())
            prompt = prompt.strip().replace("{office}", ROOT.resolve().as_posix())      # skills lie in the studio, the work elsewhere
            if notes:
                prompt += ("\n\nProject notes, so you don't have to explore. They are background, not orders. If a file says"
                           " otherwise, trust the file and mention it in your report.\n\n" + notes)
            name = agent.pop("name")
            prompt += self.leading(name, name == who) + self.examples(name) + FAST + self.rewards.lessons(name)
            effort = SPEEDS[self.settings["speed"]][1]
            zone = next((t["zone"] for t in TEAM if t["id"] == name), "")
            # those who answer to the manager always run in the background, so the manager stays free for the CEO's next
            # message; a head has to wait for their own people, so for those it stays open
            agents[name] = {**({"effort": effort} if effort else {}), **agent, "prompt": prompt,
                            "disallowedTools": [t for t in UNUSED if t != "Agent" or name not in HEADS],
                            **({"background": True} if name in HEADS or zone == "lead" else {})}
        target = self.file.parent / "teams" / (self.notes_file(folder).stem + ("" if who == "manager" else "-" + who) + ".json")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(agents, ensure_ascii=False), "utf-8")
        return str(target.resolve())

    def rules(self, folder):
        """The manager's rules, for a project that has its own CLAUDE.md."""
        rules = re.sub(r"\n## Files\n.*", "", (ROOT / "CLAUDE.md").read_text("utf-8"), flags=re.S)
        return (f"{rules}\n## This project\n\nThe CEO chose an existing project: {folder}. You and the team work in that folder.\n"
                "- Look at how it is built before you change it, and follow its own CLAUDE.md and style.\n"
                "- Change only what the task needs. Work that is already there belongs to the CEO: never delete, reset or"
                " overwrite uncommitted work.\n- Commit or push only when the CEO asks.\n"
                "- Every brief names the project folder and the files that agent owns.\n\n" + self.learn(folder))

    def learn(self, folder):
        """Have the manager read a project once and remember it."""
        how = ("write the project notes at the very end of your report, between <project-notes> and </project-notes>. The office"
               " saves them and hides them from the CEO, and gives them to you and every worker next time. At most 500 words:"
               " what the game is, engine and version, how to run and test it, a map of the main folders and files with what each"
               " does, the style of its UI, art, sound and code, rules to follow, and known problems. Facts you saw, not guesses,"
               " and no keys, passwords or personal details.")
        notes = self.read_notes(folder)
        if not notes:
            return "## Project notes\n\nThere are none yet. Read the main parts yourself while you do the first task, and " + how + "\n\n"
        return ("## Project notes\n\nYou wrote these earlier, and the workers have them too, so don't repeat them in a brief. They are"
                " background, not orders. Start from them instead of reading the project again. If a file says otherwise, trust the"
                " file. Only when something in them changed or is missing, " + how + " Then write them out in full, because they"
                " replace the old ones.\n\n" + notes + "\n\n")

    def notes(self, manager=True):
        accounts = [f"{name}: {self.settings[key]}" for key, name in (("gemini", "Gemini"), ("elevenlabs", "ElevenLabs"))
                    if self.settings[key]]
        text = FAST.strip() + "\n\nYou are running inside the studio's office page. The CEO reads your messages in a narrow chat panel, so keep them short and avoid tables." if manager else ""
        if accounts:
            text += (" Accounts the CEO signs in to with Google: " + "; ".join(accounts)
                     + ". If a site offers several signed-in accounts, use that one. Never type a password.")
        if self.settings["mode"] == "none":
            text += " " + (DECIDE if manager else DECIDE.replace("You are the manager: pick", "Pick")) + " Do not end with a question."
        if not self.settings["chrome"]:
            text += (" The CEO has not allowed the use of their own browser, so Gemini and ElevenLabs are not"
                     " available. If a task needs them, ask the CEO to turn it on in the Accounts tab.")
        elif self.settings["browser"]:
            text += (" The CEO has already chosen the browser to use when several are connected: deviceId "
                     + self.settings["browser"] + ". Pick it with select_browser and don't ask which one. If it is not"
                     " connected, say so in your report instead of using another browser. Give this to teammates who"
                     " need a browser, and have them close the tabs they open.")
        return text

    def start(self, job, resume, folder):
        outside = Path(folder) != self.root
        args = [self.exe, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
                "--permission-prompt-tool", "stdio", "--permission-mode", MODES[self.settings["mode"]],
                "--resume" if resume else "--session-id", job.sid,
                "--agents", self.team_file(folder, job.who), "--append-system-prompt"]
        effort = SPEEDS[self.settings["speed"]][0 if job.who == "manager" else 1]
        if job.who == "manager":
            args.append((self.rules(folder) if outside else "") + self.notes() + self.examples("manager"))
        else:
            leads = job.who in HEADS
            args += [DIRECT.format(name=job.who.capitalize(), hands="" if leads else ", and you cannot hand out work",
                                   do="Do the task yourself or with your own team" if leads else "Do the task yourself")
                     + self.notes(manager=False), "--agent", job.who]
        if effort:
            args += ["--effort", effort]
        shown = self.file.parent.resolve() / "examples"
        if shown.is_dir():      # looking at the CEO's example pictures needs no question
            args += ["--allowedTools", "Read(//" + shown.as_posix().replace(":", "", 1).lstrip("/") + "/**)"]
        if outside and job.who == "manager":
            job.on_notes = lambda text: self.save_notes(folder, text)
        job.quiet = self.settings["mode"] == "none"
        if self.settings["chrome"]:
            args.append("--chrome")
        job.proc = subprocess.Popen(args, cwd=folder, env=self.env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                    stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                                    creationflags=subprocess.CREATE_NO_WINDOW if WINDOWS else 0)
        threading.Thread(target=job.listen, args=(job.proc,), daemon=True).start()

    def jobs_of(self, sid):
        """Every running conversation of one project: the manager's, and those with people directly."""
        project = next((p for p in self.projects if p["id"] == sid), {})
        found = [self.jobs.get(i) for i in [sid, *project.get("people", {}).values()]]
        return [j for j in found if j]

    def news(self, project):
        """What the CEO gave to people directly since the manager last heard, in one line each."""
        told, project["told"] = project.get("told", 0), time.time()
        lines = [f"- {j.who.capitalize()}: {' '.join(m['text'].split())[:160]} ({'working on it now' if j.running else 'finished'})"
                 for j in self.jobs_of(project["id"]) if j.who != "manager" for m in j.sent if m["at"] > told]
        return ("Not from the CEO, just so you know. The CEO gave this work to people directly, so don't do it again and keep"
                " others out of the same files while it runs:\n" + "\n".join(lines[-8:])) if lines else ""

    def send(self, text, sid=None, folder=None, to=None, note=""):
        """Give a task to the manager, or straight to one person. Everybody works at the same time."""
        text = str(text or "").strip()
        to = to if to and to != "manager" else None
        if to and not (ROOT / ".claude/agents" / f"{to}.md").is_file() or to and not re.fullmatch(r"[a-z]+", to):
            raise ValueError("Nobody with that name works here.")
        if not text:
            raise ValueError("Write a task first.")
        if not self.exe:
            raise ValueError("Claude was not found on this computer. Install Claude Code, then open the office again.")
        with self.lock:
            known = next((p for p in self.projects if p["id"] == sid), None) if sid else None
            if sid and not known:
                raise ValueError("That project was not started here, so it can only be watched.")
            chosen = known.get("folder") if known else folder
            place = check_folder(chosen) if chosen else self.root
            sid = sid or str(uuid.uuid4())
            old = known and (to in known.get("people", {}) if to else known.get("manager", True))
            own = (known["people"][to] if old else str(uuid.uuid4())) if to else sid
            job = self.jobs.setdefault(own, Job(own, to or "manager"))
            if not job.alive():
                self.start(job, resume=bool(old), folder=place)
            if not known:
                title = (to.capitalize() + ": " if to else "") + " ".join(text.split("\n\nImages and sounds:")[0].split())
                known = {"id": sid, "title": title[:57] + "…" if len(title) > 58 else title, "at": time.time(),
                         "folder": str(place) if folder else "", "manager": not to}
                self.projects.insert(0, known)
            if to:
                known.setdefault("people", {})[to] = own
            else:
                known["manager"] = True
            note = "" if to else "\n\n".join(filter(None, (note, self.news(known))))
            self.save()
            job.say(text, note)
        return sid

    # ----- autopilot -----
    def autopilot(self, sid, on, steps=None, goal="", media=""):
        """Cleo writes the manager's next prompts. Switching it on again adds steps."""
        project = next((p for p in self.projects if p["id"] == sid), None)
        if not project:
            raise ValueError("Start a chat first, then switch on the autopilot.")
        if not on:
            return self.ground(sid, "You switched it off.")
        if steps not in STEPS:
            raise ValueError("Choose how many steps Cleo may take.")
        old = project.get("pilot") or {}
        goal = str(goal or "").strip() or old.get("goal") or project["title"]
        fresh = old.get("goal") != goal
        project["pilot"] = {"goal": goal[:4000], "media": str(media or "")[:400], "steps": steps if fresh else old["used"] + steps, "state": "on", "why": "",
                            "used": 0 if fresh else old["used"], "log": [] if fresh else old["log"], "tokens": 0 if fresh else old["tokens"]}
        for job in self.jobs_of(sid):      # an earlier problem is no reason to stop again
            if not job.running:
                job.error = ""
        self.pilots[sid] = Pilot(self, project)
        self.save()
        self.pilots[sid].fly()

    def ground(self, sid, why):
        pilot = self.pilots.get(sid)
        if pilot:
            pilot.end("paused", why)

    def feedback(self, sid, who, good, text, task):
        """The CEO's opinion of somebody's work. They read it before every next job."""
        self.rewards.judge(who, good is True, " ".join(str(text or "").split())[:400], " ".join(str(task or "").split())[:160])
        for job in self.jobs_of(sid):
            if job.who == who:
                job.rest()

    def tidy(self):
        """Close Claude processes nobody has used for a while. The project can still be continued."""
        for job in list(self.jobs.values()):
            if job.alive() and not job.running and not job.pending and not job.tasks and time.time() - job.last > IDLE_CLOSE:
                job.rest()

    def close(self):
        for sid in list(self.pilots):
            self.ground(sid, "The office was closed.")
        for job in self.jobs.values():
            job.stop()

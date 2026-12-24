"""The office: a page on this computer for giving the studio work and watching it.

Activity comes from the logs Claude Code already writes in ~/.claude/projects.
They are only read, never changed. Starting work is handled in studio.py.
"""
import atexit
import base64
import json
import os
import re
import sys
import time
import webbrowser
from bisect import bisect_left, bisect_right
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from urllib.parse import parse_qs, quote, urlparse

from pilot import MARK
from studio import Studio, check_folder, pick_folder

HERE = Path(__file__).resolve().parent
PROJECTS = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / "projects"
WORK = HERE.parent / "work"
PORT = next((int(a) for a in sys.argv[1:] if a.isdigit()), 4777)

TEAM = json.loads((HERE / "team.json").read_text("utf-8"))
TEAM_IDS = {t["id"] for t in TEAM}
STALE_SECONDS = 15 * 60      # a silent agent is treated as stopped after this
SESSION_DAYS = 7
IDLE_GAP = 5 * 60            # a longer silence with nothing running is a break
MEDIA = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
         ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".glb": "model/gltf-binary"}
SKIP = {"node_modules", "Library", "Temp", "Logs", "obj", "build", "__pycache__"}
LOOKUPS = {"Read", "Grep", "Glob"}
HAND_IN = "SubagentHandback"     # how an agent delivers its report and ends its job


def seconds(stamp):
    try:
        return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return None


def short(text, limit=90):
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def describe(tool, args):
    """One plain sentence for a tool call."""
    args = args if isinstance(args, dict) else {}
    name = os.path.basename(str(args.get("file_path") or args.get("notebook_path") or "").replace("\\", "/"))
    if tool in ("Bash", "PowerShell"):
        return short(args.get("description") or "Running a command")
    if tool == "Read":
        return f"Reading {name}"
    if tool == "Write":
        return f"Writing {name}"
    if tool in ("Edit", "NotebookEdit"):
        return f"Editing {name}"
    if tool in LOOKUPS:
        return "Searching the files"
    if tool == "Agent":
        return short(f"Giving out work: {args.get('description', '')}")
    if tool == "SendMessage":
        return "Messaging a teammate"
    if tool == "Skill":
        return short(f"Loading the {args.get('skill', '')} skill")
    if tool in ("WebSearch", "WebFetch"):
        return "Looking something up online"
    if "Claude_Browser" in tool or "claude-in-chrome" in tool:
        return "Using the browser"
    if tool.endswith("update_plan"):
        return "Updating the task list"
    if tool.endswith("wrap_up"):
        return "Wrapping up"
    return short("Using " + tool.split("__")[-1].replace("_", " "))


def lines_of(text, most=14, last=False):
    rows = [r.replace("\t", "  ").rstrip()[:88] for r in str(text or "").splitlines() if r.strip()]
    return rows[-most:] if last else rows[:most]


def private(name):
    return bool(re.search(r"(^|[\\/])\.env|secret|credential|password|token|\.(pem|key|keystore|jks|p12)$", str(name), re.I))


def screen_for(tool, args):
    """What somebody has on their monitor when they start a step."""
    args = args if isinstance(args, dict) else {}
    path = str(args.get("file_path") or args.get("notebook_path") or "")
    name = os.path.basename(path.replace("\\", "/"))
    if private(path):
        return {"kind": "note", "title": name, "lines": ["This file is private, so it is not shown."], "private": True}
    if tool == "Write":
        return {"kind": "code", "title": name, "lines": lines_of(args.get("content"))}
    if tool == "Edit":
        old, new = lines_of(args.get("old_string"), 5), lines_of(args.get("new_string"), 9)
        return {"kind": "edit", "title": name, "lines": ["- " + r for r in old if r not in new] + ["+ " + r for r in new]}
    if tool == "Read":
        return {"kind": "code", "title": name, "lines": []}
    if tool in ("Bash", "PowerShell"):
        return {"kind": "terminal", "title": short(args.get("description") or "Command", 60), "lines": ["$ " + r for r in lines_of(args.get("command"), 5)]}
    if tool in LOOKUPS:
        return {"kind": "search", "title": "Searching the files", "lines": [short(args.get("pattern"), 80)]}
    if tool in ("WebSearch", "WebFetch"):
        return {"kind": "web", "title": short(args.get("query") or args.get("url"), 60), "lines": []}
    if tool == "Agent":
        return {"kind": "note", "title": short(args.get("description"), 60), "lines": lines_of(args.get("prompt"), 10)}
    if "Claude_Browser" in tool or "claude-in-chrome" in tool:
        return {"kind": "web", "title": short(args.get("url") or "Browser", 60), "lines": [short(args.get("text"), 80)] if args.get("text") else []}
    return {"kind": "note", "title": describe(tool, args), "lines": []}


class Log:
    """One conversation log, read forward as it grows."""

    def __init__(self, path):
        self.path = path
        self.reset()

    def reset(self):
        self.offset = 0
        self.usage = {}        # message id -> usage; a message spans several lines
        self.calls = {}        # tool call id -> call
        self.message_calls = {}
        self.lookups = {}      # lookup -> when it was last made
        self.written = {}      # file -> when it was last written
        self.changes = []      # when this agent did something that may have changed files
        self.active = 0.0      # seconds worked, without idle gaps between jobs
        self.first = self.last = None
        self.phase = "thinking"
        self.hand_ins = set()
        self.model = self.title = self.cwd = ""
        self.chat = []
        self.queue = []        # messages from the CEO that Claude has not read yet
        self.turns = self.counted = 0      # finished jobs, and the steps they took
        self.screen = None
        self.shows = None      # the step whose result belongs on the screen
        self.picture = None    # (kind, base64) of the last image seen

    def refresh(self):
        size = self.path.stat().st_size
        if size < self.offset:
            self.reset()
        if size == self.offset:
            return
        with open(self.path, "rb") as f:
            f.seek(self.offset)
            data = f.read()
        end = data.rfind(b"\n") + 1      # leave a half-written line for next time
        self.offset += end
        for line in data[:end].splitlines():
            try:
                record = json.loads(line)
            except ValueError:
                continue
            if isinstance(record, dict):
                self.feed(record)

    def feed(self, r):
        kind = r.get("type")
        if kind == "custom-title":
            self.title = r.get("customTitle") or self.title
        self.cwd = self.cwd or r.get("cwd") or ""
        if kind == "queue-operation":
            return self.line_up(r)
        message = r.get("message")
        if kind not in ("assistant", "user") or not isinstance(message, dict):
            return
        when = seconds(r.get("timestamp"))
        if when:
            gap = when - (self.last or when)
            if gap < IDLE_GAP or any(c["open"] for c in self.calls.values()):
                self.active += max(0, gap)
            self.first = self.first or when
            self.last = when
        content = message.get("content")
        blocks = [b for b in content if isinstance(b, dict)] if isinstance(content, list) else []
        if kind == "assistant":
            mid = message.get("id") or r.get("uuid")
            if message.get("model") not in (None, "<synthetic>"):
                self.model = message["model"]
            if message.get("usage"):
                self.usage[mid] = message["usage"]
                if message.get("model") != "<synthetic>":      # not a notice from the program itself
                    self.hear("manager", blocks, when)
            for b in blocks:
                if b.get("type") == "tool_use" and b.get("name") == HAND_IN:
                    self.hand_ins.add(b.get("id"))
                elif b.get("type") == "tool_use" and b.get("id") not in self.calls:
                    self.start(b, mid, when)
            ended = message.get("stop_reason") in ("end_turn", "stop_sequence")
            if ended and self.phase != "done" and len(self.calls) > self.counted:      # a chat without any work is not a job
                self.turns, self.counted = self.turns + 1, len(self.calls)
            self.phase = "done" if ended else "thinking"
        else:
            if not r.get("isMeta"):
                self.hear("ceo", [{"type": "text", "text": content}] if isinstance(content, str) else blocks, when)
            for b in blocks:
                call = self.calls.get(b.get("tool_use_id")) if b.get("type") == "tool_result" else None
                if call:
                    call["open"] = False
                    call["failed"] = bool(b.get("is_error"))
                    self.look(b)
            handed_in = any(b.get("tool_use_id") in self.hand_ins and not b.get("is_error") for b in blocks)
            self.phase = "done" if handed_in else "thinking"

    def line_up(self, r):
        """Messages wait in line while Claude is in the middle of a step. Show them at once, in the right place."""
        if r.get("operation") == "enqueue" and isinstance(r.get("content"), str):
            before = len(self.chat)
            self.hear("ceo", [{"type": "text", "text": r["content"]}], seconds(r.get("timestamp")))
            self.queue.append(self.chat[-1] if len(self.chat) > before else None)
            if self.queue[-1]:
                self.queue[-1]["waiting"] = True
        elif self.queue:
            wanted = clean(r["content"]) if isinstance(r.get("content"), str) else None
            entry = next((m for m in self.queue if m and m["text"] == wanted), None) if wanted else None
            entry = self.queue.pop(self.queue.index(entry)) if entry else self.queue.pop(0) if wanted is None else None
            if entry:
                entry["waiting"] = False

    def look(self, block):
        """Put the result of the latest step on the screen."""
        content = block.get("content")
        parts = [p for p in content if isinstance(p, dict)] if isinstance(content, list) else [{"type": "text", "text": str(content or "")}]
        source = next((p.get("source") for p in reversed(parts) if p.get("type") == "image" and isinstance(p.get("source"), dict)), None)
        if self.screen is None or self.screen.get("private"):
            return
        if source and source.get("type") == "base64" and source.get("media_type") in MEDIA.values():
            self.picture = (source["media_type"], source.get("data") or "")
            self.screen = {**self.screen, "picture": (self.screen.get("picture") or 0) + 1}
        if block.get("tool_use_id") != self.shows or block.get("is_error"):
            return
        text, kind = "\n".join(p.get("text") or "" for p in parts if p.get("type") == "text"), self.screen["kind"]
        if kind == "code" and not self.screen["lines"]:
            self.screen = {**self.screen, "lines": lines_of(re.sub(r"(?m)^\s*\d+(\t|\u2192)", "", text))}
        elif kind in ("terminal", "search"):
            self.screen = {**self.screen, "lines": self.screen["lines"] + lines_of(text, 14 - len(self.screen["lines"]), last=kind == "terminal")}

    def hear(self, who, blocks, when):
        """Keep what was said, without the notes the system adds."""
        for b in blocks:
            text = clean(b.get("text")) if b.get("type") == "text" else ""
            if who == "ceo" and any(m["text"] == text and "waiting" in m for m in self.chat[-12:] if m["who"] == "ceo"):
                continue      # already shown when it was put in line
            if text and not (who == "ceo" and text.startswith(("<", "[Request interrupted", "[SYSTEM NOTIFICATION", "[Image:", "Another Claude session"))):
                self.chat.append({"who": who, "text": text, "at": when or 0})
                if who != "ceo":
                    self.screen = {"kind": "note", "title": "Writing", "lines": lines_of(text, 12), "picture": (self.screen or {}).get("picture")}
                    self.shows = None
        del self.chat[:-80]

    def start(self, block, mid, when):
        tool, args = block.get("name", ""), block.get("input", {})
        if self.chat and self.chat[-1]["who"] != "ceo":
            self.chat[-1]["step"] = True      # said on the way, not the answer
        self.screen, self.shows = {"picture": (self.screen or {}).get("picture"), **screen_for(tool, args)}, block["id"]
        previous = None
        if tool in LOOKUPS:
            key = tool + json.dumps(args, sort_keys=True)
            previous = self.lookups.get(key)
            self.lookups[key] = when
        elif when:
            self.changes.append(when)
        if tool in ("Write", "Edit", "NotebookEdit"):
            self.written[str(args.get("file_path") or args.get("notebook_path"))] = when or 0
        self.calls[block["id"]] = {
            "text": describe(tool, args), "tool": tool, "at": when, "mid": mid,
            "open": True, "failed": False, "previous": previous, "repeat": False,
        }
        self.message_calls[mid] = self.message_calls.get(mid, 0) + 1

    def mark_repeats(self, changes):
        """A lookup is wasted only if nobody on the team changed anything since the last one."""
        for c in self.calls.values():
            if c["previous"] and c["at"]:
                c["repeat"] = bisect_left(changes, c["previous"]) == bisect_right(changes, c["at"])

    def summary(self):
        new = cached = output = 0
        for u in self.usage.values():
            out = u.get("output_tokens") or 0
            new += (u.get("input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0) + out
            cached += u.get("cache_read_input_tokens") or 0
            output += out
        failed = repeated = 0
        wasted = 0.0
        for c in self.calls.values():
            if c["failed"] or c["repeat"]:
                failed += c["failed"]
                repeated += c["repeat"] and not c["failed"]
                out = self.usage.get(c["mid"], {}).get("output_tokens") or 0
                wasted += out / self.message_calls[c["mid"]]
        return {"new": new, "cached": cached, "output": output, "wasted": round(wasted),
                "actions": len(self.calls), "failed": failed, "repeated": repeated}

    def now(self):
        open_calls = [c for c in self.calls.values() if c["open"]]
        if self.phase == "done":
            return "done", ""
        if open_calls:
            return "working", open_calls[-1]["text"]
        return "thinking", "Thinking"


def clean(text):
    return re.sub(r"<system-reminder.*?</system-reminder[^>]*>|<project-notes>.*?</project-notes>|<office>.*?</office>", "", text or "", flags=re.S).strip()


FOLDERS = {}      # log folder -> the project folder it belongs to


def known_folders():
    """Project folders on this PC where Claude has worked before, latest first."""
    found = {}
    for logs in PROJECTS.glob("*"):
        files = sorted(logs.glob("*.jsonl"), key=lambda p: p.stat().st_mtime, reverse=True) if logs.is_dir() else []
        if not files:
            continue
        if logs not in FOLDERS:
            with open(files[0], encoding="utf-8", errors="replace") as f:
                for line in f:
                    if '"cwd"' in line:
                        try:
                            FOLDERS[logs] = json.loads(line)["cwd"]
                            break
                        except (ValueError, KeyError, TypeError):
                            pass
        folder = FOLDERS.get(logs)
        if folder and "scratch-workspaces" not in folder and "worktrees" not in folder:
            found[folder] = max(found.get(folder, 0), files[0].stat().st_mtime)
    good = []
    for folder in sorted(found, key=found.get, reverse=True):
        try:
            path = check_folder(folder)
        except (ValueError, OSError):
            continue
        if path != HERE.parent:
            good.append({"path": str(path), "name": path.name})
    return good


LOGS = {}
LOCK = Lock()


def log_for(path):
    log = LOGS.get(path)
    if log is None:
        log = LOGS[path] = Log(path)
    log.refresh()
    return log


def list_sessions():
    found = []
    limit = time.time() - SESSION_DAYS * 86400
    for path in PROJECTS.glob("*/*.jsonl"):
        try:
            changed = path.stat().st_mtime
        except OSError:
            continue
        if changed >= limit:
            found.append((changed, path))
    found.sort(key=lambda x: x[0], reverse=True)
    return found[:25]


def label_for(path):
    """Session name, from the end of the log so big logs stay quick."""
    title = cwd = ""
    with open(path, "rb") as f:
        f.seek(max(0, path.stat().st_size - 262144))
        for line in f.read().splitlines():
            if b'"custom-title"' not in line and b'"cwd"' not in line:
                continue
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if not isinstance(r, dict):
                continue
            if r.get("type") == "custom-title":
                title = r.get("customTitle") or title
            cwd = r.get("cwd") or cwd
    folder = os.path.basename(cwd.replace("\\", "/").rstrip("/"))
    return short(title or folder or path.stem[:8], 60)


def merge(person, runs):
    """Fold every run of one person into one card."""
    total = {k: 0 for k in ("new", "cached", "output", "wasted", "actions", "failed", "repeated")}
    feed, active = [], 0.0
    for run in runs:
        for k, v in run["log"].summary().items():
            total[k] += v
        feed += [{"at": c["at"] or 0, "text": c["text"], "failed": c["failed"], "repeat": c["repeat"]}
                 for c in list(run["log"].calls.values())[-30:]]
        active += run["log"].active
    feed.sort(key=lambda x: x["at"], reverse=True)
    busy = [r for r in runs if r["state"] in ("working", "thinking")]
    lead = max(busy or runs, key=lambda r: r["log"].last or 0) if runs else None
    useful = total["actions"] - total["failed"] - total["repeated"]
    person.update(total)
    person.update({
        "runs": len(runs), "seconds": round(active), "feed": feed[:30],
        "useful": round(100 * useful / total["actions"]) if total["actions"] else None,
        "state": lead["state"] if lead else "idle",
        "doing": lead["doing"] if lead else "",
        "task": lead["task"] if lead else "",
        "model": lead["log"].model if lead else "",
        "screen": {k: v for k, v in (lead["log"].screen or {}).items() if k != "private"} if lead else None,
    })
    if lead and lead["log"].picture and person["screen"].get("picture") and person["screen"]["kind"] in ("web", "code", "note"):
        person["screen"]["key"] = lead["log"].path.stem + "-" + str(person["screen"]["picture"])
    elif person["screen"]:
        person["screen"].pop("picture", None)
    return person


def request_card(rid, request, names):
    """An approval or a question, ready for the page."""
    tool, args = request.get("tool_name", ""), request.get("input") or {}
    card = {"id": rid, "who": names.get(request.get("agent_id"), names.get(None, "Claude")), "tool": tool}
    if tool == "AskUserQuestion":
        return {**card, "questions": args.get("questions") or []}
    detail = args.get("command") or args.get("file_path") or args.get("url") or json.dumps(args, indent=1, ensure_ascii=False)
    return {**card, "text": describe(tool, args), "detail": str(detail)[:4000],
            "always": bool(request.get("permission_suggestions"))}


def find_work():
    """Projects in work/, newest first, each with its latest files."""
    projects = []
    if WORK.is_dir():
        for folder in WORK.iterdir():
            if not folder.is_dir() or folder.name.startswith("."):
                continue
            files = []
            for base, dirs, names in os.walk(folder):
                dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("node_modules", "Library", "__pycache__")]
                for name in names:
                    path = Path(base) / name
                    try:
                        files.append((path.stat().st_mtime, path.relative_to(WORK).as_posix()))
                    except OSError:
                        pass
                if len(files) > 3000:
                    break
            files.sort(reverse=True)
            pages = sorted((f for _, f in files if f.endswith("index.html")), key=len)
            link = lambda f: f"http://localhost:{PORT + 1}/{quote(f)}"
            projects.append({"name": folder.name, "at": files[0][0] if files else folder.stat().st_mtime, "count": len(files),
                             "play": link(pages[0]) if pages else "",
                             "files": [{"name": f.split("/", 1)[1], "url": link(f)} for _, f in files[:12]]})
    return sorted(projects, key=lambda p: p["at"], reverse=True)


def find_media(folder, since, seen={}):
    """Images, sounds and 3D models made in a project since the team first worked there, newest first: (when, name)."""
    at, found = seen.get((folder, since), (0, []))
    if time.time() - at < 8:
        return found
    found = []
    for base, dirs, names in os.walk(folder):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in SKIP]
        for name in names:
            path = Path(base) / name
            if path.suffix.lower() in MEDIA:
                try:
                    changed = path.stat().st_mtime
                except OSError:
                    continue
                if changed >= since:
                    found.append((changed, path.relative_to(folder).as_posix()))
    found = sorted(found, reverse=True)[:80]
    seen[(folder, since)] = (time.time(), found)
    return found


def people_logs(path):
    """The people called in one conversation, also by a head: (who, task, log, id of who called them)."""
    for file in sorted((path.parent / path.stem / "subagents").glob("**/agent-*.jsonl")):
        try:
            meta = json.loads(file.with_suffix(".meta.json").read_text("utf-8"))
        except (OSError, ValueError):
            meta = {}
        if not isinstance(meta, dict):
            meta = {}
        task = short(meta.get("description") or "")
        kind = (meta.get("agentType") or "helper").lower()
        named = re.match(r"\s*(\w+)\s*:\s*(.+)", task)
        if named and named[1].lower() in TEAM_IDS:
            kind, task = named[1].lower(), named[2]
        yield kind, task, log_for(file), str(meta.get("parentAgentId") or "")


def with_unread(log, job):
    """A conversation, plus messages that are sent but not in the log yet."""
    said = list(log.chat) if log else []
    heard = [m["text"] for m in said if m["who"] == "ceo"]
    return said + [{**m, "waiting": bool(log)} for m in (job.sent if job else []) if clean(m["text"]) not in heard]


def state(wanted, studio=None):
    projects = {p["id"]: p for p in studio.projects} if studio else {}
    direct = {i for p in projects.values() for i in p.get("people", {}).values()}      # shown inside their project
    sessions = [(at, p) for at, p in list_sessions() if p.stem not in direct]
    here = re.sub(r"[^A-Za-z0-9]", "-", str(HERE.parent)).lower()
    paths = {p.stem: p for _, p in sessions}
    for old in projects:       # studio projects stay reachable after the 7 days
        if old not in paths:
            paths.update({p.stem: p for p in PROJECTS.glob(f"*/{old}.jsonl")})
    listed = []
    for i, p in projects.items():
        jobs = studio.jobs_of(i)
        try:
            last = max(p["at"], *(j.last for j in jobs), paths[i].stat().st_mtime if i in paths else 0)
        except OSError:
            last = p["at"]
        listed.append({"id": i, "label": p["title"], "at": last, "studio": True, "folder": p.get("folder", ""),
                       "busy": any(j.running or j.tasks for j in jobs), "asks": any(j.pending for j in jobs)})
    listed += [{"id": p.stem, "label": label_for(p), "at": at, "studio": False} for at, p in sessions if p.stem not in projects]
    if studio and not wanted and not projects:
        wanted = "new"      # first visit: go straight to the task box
    if wanted == "new" or wanted not in projects and not paths:
        return {"session": "new" if wanted == "new" else None, "sessions": listed, "people": [dress(merge(dict(t), []), studio) for t in TEAM],
                "chat": [], "requests": [], "skipped": [], "error": "", "running": False, "studio": True, "now": time.time()}
    if wanted in projects:
        sid, path = wanted, paths.get(wanted)
    else:
        own = [p for _, p in sessions if p.stem in projects] or [p for _, p in sessions if p.parent.name.lower() == here]
        path = paths.get(wanted) or (own[0] if own else sessions[0][1] if sessions else next(iter(paths.values())))
        sid = path.stem
    project = projects.get(sid)
    job = studio.jobs.get(sid) if studio else None
    main = log_for(path) if path else None
    phase, doing = main.now() if main else ("done", "")
    if job:       # started here, so we know for certain
        phase = "done" if not job.running else "thinking" if phase == "done" else phase
        doing = doing or "Reading your message"
    elif phase != "done" and (project or time.time() - path.stat().st_mtime > STALE_SECONDS):
        phase = "done"
    if phase == "done":
        doing = ""

    names, groups, logs = {None: "Claude"}, {}, [main] if main else []
    chat = [{**m, "job": sid} for m in with_unread(main, job)]

    def add_people(file, job):
        """Everybody called in one conversation. A head's own people wait with the head, so silence is only checked for them all."""
        called = [(log.path.stem.removeprefix("agent-"), kind, task, log) for kind, task, log, _ in people_logs(file)]
        quiet = time.time() - max((log.path.stat().st_mtime for *_, log in called), default=0) > STALE_SECONDS
        for agent, kind, task, log in called:
            names[agent] = kind.capitalize()
            run_state, run_doing = log.now()
            ended = job and not (job.alive() and agent in job.tasks) or project and not job
            if run_state != "done" and (ended or quiet):
                run_state, run_doing = "stopped", ""
            groups.setdefault(kind, []).append({"log": log, "state": run_state, "doing": run_doing, "task": task, "key": log.path.stem})
            logs.append(log)

    if path:
        add_people(path, job)

    talks = []      # people the CEO talks to directly: (who, job)
    for who, own in (project or {}).get("people", {}).items():
        talk = studio.jobs.get(own)
        file = next(iter(PROJECTS.glob(f"*/{own}.jsonl")), None)
        log = log_for(file) if file else None
        if file:
            add_people(file, talk)
        busy, waits = bool(talk and talk.running), bool(talk and talk.tasks)
        chat += [{**m, "job": own, "who": who if m["who"] == "manager" else "ceo", **({"to": who} if m["who"] == "ceo" else {})}
                 for m in with_unread(log, talk) if m["who"] == "ceo" or not m.get("step")]
        if talk:
            talks.append((who, talk))
        run_state, run_doing = log.now() if log else ("done", "")
        if busy:
            run_state, run_doing = ("thinking", "Thinking" if log else "Reading your message") if run_state == "done" else (run_state, run_doing)
        elif run_state != "done":
            run_state, run_doing = "stopped", ""
        elif waits:
            run_doing = "Waiting for the team"
        asked = [m["text"] for m in chat if m.get("to") == who]
        groups.setdefault(who, []).append({"log": log or Log(Path(own)), "state": run_state, "doing": run_doing, "direct": True,
                                           "task": short(asked[-1].split("\n\nImages and sounds:")[0], 70) if asked else "", "key": f"{own}:{log.turns if log else 0}", "waits": waits})
        if log:
            logs.append(log)

    changes = sorted(t for log in logs for t in log.changes)
    for log in logs:
        log.mark_repeats(changes)
    team_busy = any(r["state"] in ("working", "thinking") for g in groups.values() for r in g if not r.get("direct"))
    if phase == "done" and job and job.tasks or phase == "done" and team_busy and not project:
        doing = "Waiting for the team"
    waiting = [(i, r, {**names, None: "Claude" if j is job else who.capitalize()}) for who, j in [("manager", job), *talks] if j for i, r in list(j.pending.items())]
    if project:
        for who, runs in groups.items():
            for run in runs:
                if run["state"] == "done" and who in TEAM_IDS and (run["log"].turns or not run.get("direct")) and not run.get("waits"):
                    done = run["log"].summary()
                    studio.rewards.finished(who, run["key"], done["failed"] + done["repeated"] <= max(1, done["actions"] / 10))
    people = [merge(dict(TEAM[0]), [{"log": main, "state": phase, "doing": doing, "task": ""}] if main else [])]
    if not main and job and job.running:
        people[0].update(state="thinking", doing="Reading your message")
    people += [{**merge(dict(t), runs := groups.pop(t["id"], [])), "direct": any(r.get("direct") and r["state"] in ("working", "thinking") for r in runs)} for t in TEAM[1:]]
    for kind, runs in sorted(groups.items()):
        people.append(merge({"id": "temp-" + kind, "name": kind.replace("-", " ").capitalize(),
                             "role": "Temporary helper", "zone": "temp"}, runs))
    asking = {n.get(r.get("agent_id"), n.get(None, "Claude")) for _, r, n in waiting}
    for person in people:
        dress(person, studio)
        if person["name"] in asking:
            person.update(state="waiting", doing="Needs your answer")
    pilot = studio.pilots.get(sid) if studio else None
    if pilot and pilot.thinking:
        next(p for p in people if p["id"] == "cleo").update(state="thinking", doing="Choosing the next step")
    chat = [{**m, "who": "cleo", "auto": True, "text": m["text"].removeprefix(MARK)} if m["who"] == "ceo" and m["text"].startswith(MARK) else m for m in chat]
    chat.sort(key=lambda m: m["at"])
    everyone = [(n, j) for n, j in [("", job), *((w.capitalize() + ": ", t) for w, t in talks)] if j]
    return {
        "session": sid, "sessions": listed, "people": people, "chat": chat[-80:], "requests": [request_card(i, r, n) for i, r, n in waiting],
        "skipped": [request_card("", r, {**names, None: "Claude" if j is job else n[:-2]}) for n, j in everyone for r in j.skipped[-20:]],
        "error": next((n + j.error for n, j in everyone if j.error), ""),
        "running": any(j.running for _, j in everyone) or team_busy or (not project and phase != "done"),
        "pilot": {k: v for k, v in project["pilot"].items() if k != "log"} | {"thinking": bool(pilot and pilot.thinking)} if project and project.get("pilot") else None,
        "studio": bool(project), "now": time.time(), "busyJobs": [j.sid for _, j in everyone if j.running or j.tasks],
    }


def dress(person, studio):
    """Add the stars somebody has earned."""
    if studio and person["id"] in TEAM_IDS:
        person["rewards"] = studio.rewards.of(person["id"])
    return person


class Handler(SimpleHTTPRequestHandler):
    studio = None

    def __init__(self, *args, folder=HERE / "web", **kwargs):
        super().__init__(*args, directory=str(folder), **kwargs)

    def local(self):
        """Refuse other hostnames so a website cannot reach the office through DNS tricks."""
        if (self.headers.get("Host") or "").split(":")[0] in ("localhost", "127.0.0.1"):
            return True
        self.send_error(403)
        return False

    def do_HEAD(self):
        if self.local():
            super().do_HEAD()

    def do_GET(self):
        if not self.local():
            return
        url = urlparse(self.path)
        if url.path == "/api/state":
            return self.reply(self.read_state, parse_qs(url.query).get("session", [""])[0])
        if url.path == "/api/work":
            return self.reply(self.read_work, parse_qs(url.query).get("session", [""])[0])
        if url.path == "/api/media":
            return self.show_media(parse_qs(url.query))
        if url.path == "/api/screen":
            return self.show_screen(parse_qs(url.query).get("key", [""])[0])
        if url.path == "/api/folders":
            return self.reply(lambda: {"folders": known_folders()})
        super().do_GET()

    def read_state(self, wanted):
        studio = self.studio
        if studio:
            studio.check_login()
            studio.tidy()
        with LOCK:
            body = state(wanted, studio)
        if studio:
            if body.get("error", "").startswith("Not logged in"):
                studio.login["ok"] = False
            body["settings"] = studio.settings
            body["claude"] = {**studio.login, "found": bool(studio.exe)}
        return body

    def read_work(self, wanted):
        """Files the team wrote in the chosen folder, and everything in the studio's own work folder."""
        project = next((p for p in self.studio.projects if p["id"] == wanted and p.get("folder")), None) if self.studio else None
        changed = []
        if project:
            written = {}
            with LOCK:
                for main in [f for i in [wanted, *project.get("people", {}).values()] for f in PROJECTS.glob(f"*/{i}.jsonl")]:
                    for file in [main, *(main.parent / main.stem / "subagents").glob("**/agent-*.jsonl")]:
                        written.update(log_for(file).written)
            for name in sorted(written, key=written.get, reverse=True)[:60]:
                path = Path(name)
                changed.append(str(path.relative_to(project["folder"])) if path.is_relative_to(project["folder"]) else name)
        place, since = self.media_place(wanted)
        media = [{"name": name, "kind": MEDIA[Path(name).suffix.lower()].split("/")[0], "at": at,
                  "url": f"api/media?session={quote(wanted)}&file={quote(name)}"} for at, name in (find_media(place, since) if place else [])]
        return {"projects": find_work(), "folder": project["folder"] if project else "", "changed": changed, "media": media}

    def media_place(self, wanted):
        """Where a project's images, sounds and models are, and when the team first worked there."""
        project = next((p for p in self.studio.projects if p["id"] == wanted), None) if self.studio else None
        if not project:
            return None, 0
        same = lambda p: str(p.get("folder") or "").lower() == str(project.get("folder") or "").lower()
        return Path(project.get("folder") or WORK).resolve(), min(p["at"] for p in self.studio.projects if same(p))

    def show_screen(self, key):
        """The last picture somebody looked at, for the monitor on their desk. For the office page only."""
        with LOCK:
            picture = next((log.picture for path, log in LOGS.items() if log.picture and key.rpartition("-")[0] == path.stem), None)
        if self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin" or not picture:
            return self.send_error(404)
        self.send_file(picture[0], base64.b64decode(picture[1]))

    def send_file(self, kind, data):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def show_media(self, query):
        """One image or sound from a project started here, for the office page only."""
        place, _ = self.media_place(query.get("session", [""])[0])
        path = (place / query.get("file", [""])[0]).resolve() if place else None
        kind = MEDIA.get(path.suffix.lower()) if path else None
        if self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin" or not kind or not path.is_relative_to(place) or not path.is_file():
            return self.send_error(404)
        self.send_file(kind, path.read_bytes())

    def do_POST(self):
        """Actions. Only the office page itself may ask for them."""
        if not self.local():
            return
        port = self.server.server_address[1]
        own = {f"http://localhost:{port}", f"http://127.0.0.1:{port}"}
        if self.headers.get("X-Office") != "1" or self.headers.get("Origin") not in own or not self.studio:
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(size)) if 0 < size <= 200_000 else None
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return self.send_error(400)
        self.reply(self.act, urlparse(self.path).path, body)

    def act(self, path, body):
        studio = self.studio
        if path == "/api/task":
            sid = body.get("session")
            tasks = body.get("tasks") or [{"text": body.get("text"), "to": body.get("to")}]
            for task in tasks[:len(TEAM)]:      # several people can start at the same moment
                sid = studio.send(task.get("text"), sid, body.get("folder"), task.get("to"))
            return {"session": sid}
        if path == "/api/browse":
            folder = pick_folder()
            return {"folder": str(check_folder(folder)) if folder else ""}
        if path == "/api/answer":
            if not any(j.answer(body.get("id"), body.get("choice"), body.get("answers")) for j in studio.jobs_of(body.get("session"))):
                raise ValueError("That request is no longer waiting.")
        elif path == "/api/stop":
            self.stop(body.get("session"), body.get("who"), body.get("job"))
        elif path == "/api/pilot":
            studio.autopilot(body.get("session"), body.get("on") is True, body.get("steps"), body.get("goal"), body.get("media"))
        elif path == "/api/feedback":
            studio.feedback(body.get("session"), str(body.get("who")), body.get("good"), body.get("text"), body.get("task"))
        elif path == "/api/open":      # show the project in File Explorer
            project = next((p for p in studio.projects if p["id"] == body.get("session")), {})
            os.startfile(check_folder(project.get("folder") or HERE.parent / "work"))
        elif path == "/api/settings":
            studio.configure(body)
        elif path == "/api/login":
            studio.sign_in()
        else:
            raise ValueError("Unknown action.")
        return {"ok": True}

    def stop(self, sid, who, own):
        """Stop everyone, one message with all the work it started, or one person."""
        jobs = self.studio.jobs_of(sid)
        if who in ("manager", "cleo") or not who and own in (None, sid):      # whoever stops the work does not want Cleo to start the next step
            self.studio.ground(sid, "You pressed stop.")
        if not who:
            for j in jobs:
                if own in (None, j.sid):
                    j.stop()
            return
        for j in jobs:
            leads = j.who == who and who != "manager"      # a head the CEO talks to: their people stop with them
            if j.who == who:
                j.halt()
            if not j.tasks:
                continue
            with LOCK:
                called = [(log.path.stem.removeprefix("agent-"), kind, by) for path in PROJECTS.glob(f"*/{j.sid}.jsonl") for kind, _, log, by in people_logs(path)]
            hit = [a for a, kind, _ in called if leads or who in (kind, "temp-" + kind)]
            for agent in hit:      # grows while it runs, so whoever works for a stopped head stops too
                hit += [a for a, _, by in called if by == agent and a not in hit]
            for agent in hit:
                j.halt_worker(agent)

    def reply(self, make, *args):
        try:
            body, code = make(*args), 200
        except ValueError as error:
            body, code = {"error": str(error)}, 400
        except Exception as error:       # keep the office open and show what broke
            body, code = {"error": f"{type(error).__name__}: {error}"}, 500
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


class WorkHandler(Handler):
    """Shows finished work from its own address, so a game made here cannot press the office's buttons."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, folder=WORK, **kwargs)

    def do_GET(self):
        if self.local():
            SimpleHTTPRequestHandler.do_GET(self)

    def do_POST(self):
        self.send_error(403)


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"      # on Windows this would let two offices share a port
    daemon_threads = True


if __name__ == "__main__":
    address = f"http://localhost:{PORT}"
    try:
        office = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        print(f"The office is already open at {address}")
        webbrowser.open(address)
        sys.exit()
    WORK.mkdir(exist_ok=True)
    Handler.studio = Studio()
    atexit.register(Handler.studio.close)
    try:
        Thread(target=Server(("127.0.0.1", PORT + 1), WorkHandler).serve_forever, daemon=True).start()
    except OSError:
        print(f"Port {PORT + 1} is taken, so finished work cannot be opened from the office.")
    print(f"Office open at {address}. Keep this window open while the team works.", flush=True)
    if "--open" in sys.argv:
        webbrowser.open(address)
    try:
        office.serve_forever()
    except KeyboardInterrupt:
        pass

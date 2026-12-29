import json
import os
import re
import sqlite3
import sys
import time
from collections import Counter
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import NamedTuple, Optional

TICK_SECONDS = 2
RETRY_SECONDS = 30
FORCED_REREAD_SECONDS = 120
LOCKED_TICKS_BEFORE_FAILING = 5
HISTORY_SECONDS = 35 * 86400
CREW_SECONDS = 26 * 3600
CREW_BUCKET_SECONDS = 900
OPENCODE_VISIBLE_SECONDS = 7 * 86400
OPENCODE_LATE_COMPLETION_SECONDS = 6 * 3600
LIVE_SECONDS = 300
TOOL_AFTERGLOW_SECONDS = 15
IDLE_SECONDS = 600
ERROR_SECONDS = 600
MAX_AGENTS_PER_PROFILE = 4
MAX_RAW_TITLE = 300
RECENT_SESSIONS = 8
RECENT_MESSAGES = 60

HERMES_HOME = Path("/var/lib/hermes/.hermes")
NINEROUTER_DB = Path("/var/lib/9router/data/db/data.sqlite")
OPENCODE_DB = Path("~/.local/share/opencode/opencode.db").expanduser()
PROC = Path("/proc")

RUN_FAILURES = {"crashed", "timed_out", "spawn_failed", "gave_up"}
QUOTA_WINDOWS = {"five_hour": "Session (5h)", "seven_day": "Weekly", "month": "Credits"}
HERMES_ROUTER_ALIAS = "hermes-agent"
PERSONA_NAME = re.compile(r"^You are ([^\W\d_][\w-]{1,30})(?=[,.]|\s*$)", re.MULTILINE)

TOOL_ACTIVITY = {
    "terminal": "running", "execute_code": "running", "process": "running", "execute": "running",
    "shell": "running", "bash": "running", "tool_call": "running",
    "read_file": "reading", "skill_view": "reading", "skills_list": "reading", "vision_analyze": "reading",
    "tool_describe": "reading", "read": "reading", "list": "reading",
    "hindsight_recall": "searching", "glob": "searching", "grep": "searching",
    "patch": "coding", "write_file": "coding", "write": "coding", "edit": "coding", "apply_patch": "coding",
    "delegate_task": "delegating", "cronjob": "delegating", "task": "delegating",
    "hindsight_retain": "writing", "skill_manage": "writing", "memory": "writing",
    "clarify": "waiting", "question": "waiting",
    "todo": "thinking", "todowrite": "thinking",
}
WORD_ACTIVITY = [
    ({"kanban", "delegate", "subagent"}, "delegating"),
    ({"search", "query", "browser", "web", "websearch", "webfetch", "fetch"}, "searching"),
    ({"read", "get", "list", "retrieve", "view", "describe"}, "reading"),
    ({"memory", "send", "message", "post", "patch", "create", "update", "write", "comment"}, "writing"),
    ({"edit"}, "coding"),
]

# Folder names may hold spaces, so an absolute path ends at its file extension or, without one, at the end of the title.
PRIVATE_IN_TITLES = [
    re.compile(r"\S+@\S+\.\S+"),
    re.compile(r"\w*(?:pass|pwd|pw|secret|token|key)\w*\s*[=:]\s*\S+"
               r"|\b(?:A[KS]IA[A-Z0-9]|AIza|eyJ|gh[a-z]_|github_pat_|glpat-|xox[a-z]-|sk-)[\w.-]+", re.IGNORECASE),
    re.compile(r"(?:\b[A-Za-z]:[\\/]|\\\\|(?<![^\s\"'(])~?/[^\s/]+/)(?:.*\.[A-Za-z]\w{0,7}\b(?!.*[\\/])|.*)"),
    re.compile(r"\S*(?:\\|/[^\s/]+/)\S*"),
]


def tool_activity(tool_name):
    name = tool_name.rsplit("__", 1)[-1].lower()
    if name in TOOL_ACTIVITY:
        return TOOL_ACTIVITY[name]
    words = set(re.split(r"[^a-z0-9]+", name))
    return next((activity for keywords, activity in WORD_ACTIVITY if words & keywords), "running")


def label_activity(label):
    if not label:
        return None
    if re.search(r"waiting for (user|plugin) (approval|clarify)", label):
        return "waiting"
    tool = re.match(r"(?:executing tool|executing \d+ tools concurrently|tool completed): ([\w-]+)", label)
    if tool:
        return tool_activity(tool.group(1))
    if re.search(r"(command|execute_code) running", label):
        return "running"
    return "thinking"


class Session(NamedTuple):
    id: str
    title: Optional[str]
    model: Optional[str]
    started_at: float
    turn_started_at: Optional[float]
    ended: bool
    message_at: float
    role: Optional[str]
    finished_tool: Optional[str] = None
    pending_tool: Optional[str] = None
    label: Optional[str] = None
    label_at: float = 0
    failed: bool = False

    @property
    def last_active_at(self):
        return max(self.message_at, self.label_at)

    def activity(self, now):
        quiet = now - self.last_active_at
        if self.failed and quiet < ERROR_SECONDS:
            return "error"
        label_is_newest = self.label is not None and self.label_at >= self.message_at
        answered = self.role == "assistant" and not self.pending_tool
        if self.ended or quiet >= LIVE_SECONDS or (answered and not label_is_newest):
            return "idle" if quiet < IDLE_SECONDS else "sleeping"
        if label_is_newest:
            return self.label
        if self.pending_tool:
            return tool_activity(self.pending_tool)
        if self.finished_tool and quiet < TOOL_AFTERGLOW_SECONDS:
            return tool_activity(self.finished_tool).replace("waiting", "thinking")
        return "thinking"


def is_live(activity):
    return activity not in ("idle", "sleeping", "error")


def clean_title(title):
    if not title:
        return None
    title = title[:MAX_RAW_TITLE]
    for private in PRIVATE_IN_TITLES:
        title = private.sub("\u2026", title)
    title = " ".join(title.split())
    return title if len(title) <= 80 else title[:79] + "\u2026"


def whole(seconds):
    return int(seconds) if seconds else None


def farm_agent(agent_id, harness, name, session, activity):
    since = session.turn_started_at if is_live(activity) else session.last_active_at
    return {
        "id": agent_id, "host": "vps", "harness": harness, "name": name,
        "title": clean_title(session.title), "model": session.model, "activity": activity,
        "since": whole(since or session.last_active_at), "lastActiveAt": whole(session.last_active_at),
    }


def open_readonly(path):
    return closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True, timeout=0.2))


def file_signature(path):
    def stamp(file):
        try:
            stat = file.stat()
        except FileNotFoundError:
            return None
        return (stat.st_mtime_ns, stat.st_size) if stat.st_size else None
    return stamp(path), stamp(path.with_name(path.name + "-wal"))


def is_locked(error):
    return isinstance(error, sqlite3.OperationalError) and re.search("locked|busy", str(error)) is not None


class Source:
    def __init__(self, name, path):
        self.name = name
        self.path = path
        self.signature = None
        self.read_at = 0
        self.retry_at = 0
        self.locked_ticks = 0
        self.failing = False
        self.new_requests = []

    def read(self, now):
        raise NotImplementedError

    def agents(self, now):
        return []

    def current_signature(self):
        return file_signature(self.path)

    def poll(self, now):
        if now < self.retry_at:
            return
        try:
            signature = self.current_signature()
            is_unread = self.failing or self.locked_ticks or signature != self.signature
            if not is_unread and now - self.read_at < FORCED_REREAD_SECONDS:
                return
            self.read(now)
        except Exception as error:
            self.fail(error, now)
            return
        self.signature, self.read_at = signature, now
        self.locked_ticks, self.failing = 0, False

    def poll_agents(self, now):
        try:
            return self.agents(now)
        except Exception:
            self.failing = True
            return []

    def fail(self, error, now):
        if is_locked(error):
            self.locked_ticks += 1
            is_never_read = self.read_at == 0
            self.failing = self.failing or is_never_read or self.locked_ticks >= LOCKED_TICKS_BEFORE_FAILING
        else:
            self.retry_at = now + RETRY_SECONDS
            self.failing = True

    def take_requests(self):
        requests, self.new_requests = self.new_requests, []
        return requests


class KanbanSource(Source):
    def __init__(self, path):
        super().__init__("kanban", path)
        self.titles = {}
        self.running = {}
        self.last_ended = {}

    def read(self, now):
        with open_readonly(self.path) as db:
            titles = dict(db.execute("SELECT id, title FROM tasks"))
            running = db.execute(
                "SELECT profile, task_id, started_at, last_heartbeat_at, claim_expires FROM task_runs"
                " WHERE status = 'running' AND ended_at IS NULL ORDER BY started_at").fetchall()
            ended = db.execute(
                "SELECT profile, task_id, outcome, ended_at FROM task_runs WHERE ended_at > ? ORDER BY ended_at",
                (now - ERROR_SECONDS,)).fetchall()
        self.titles = titles
        self.running = {row[0]: row[1:] for row in running}
        self.last_ended = {row[0]: row[1:] for row in ended}

    def task_title(self, session_title):
        task = re.search(r"\bt_[0-9a-f]{6,}\b", session_title or "")
        return self.titles.get(task.group()) if task else session_title

    def run_session(self, profile, now):
        if profile not in self.running:
            return None
        task_id, started_at, heartbeat_at, claim_expires = self.running[profile]
        alive_at = max(started_at or 0, heartbeat_at or 0)
        if now - alive_at >= LIVE_SECONDS and (claim_expires or 0) <= now:
            return None
        return Session(task_id, self.titles.get(task_id), None, started_at, started_at, False, alive_at, "user")

    def recent_failure(self, profile, now):
        if profile not in self.last_ended:
            return None
        task_id, outcome, ended_at = self.last_ended[profile]
        if outcome not in RUN_FAILURES or now - ended_at >= ERROR_SECONDS:
            return None
        return Session(task_id, self.titles.get(task_id), None, ended_at, ended_at, True, ended_at, None, failed=True)


def is_direct(usage_key):
    return "commandcode.ai" in usage_key[3]


class HermesSource(Source):
    def __init__(self, profile, path, kanban):
        super().__init__(f"hermes:{profile}", path)
        self.profile = profile
        self.kanban = kanban
        self.sessions = []
        self.sent_usage = {}
        self.token_buckets = Counter()
        is_root = profile == "default"
        self.profile_name = "Hermes" if is_root else profile.capitalize()
        self.agent_name = self.profile_name
        self.agent_id = "vps:hermes" if is_root else f"vps:hermes:{profile}"

    def read_persona_name(self):
        try:
            persona = self.path.with_name("SOUL.md").read_text(encoding="utf-8", errors="replace")
        except OSError:
            return self.profile_name
        named = PERSONA_NAME.search(persona)
        return named.group(1)[0].upper() + named.group(1)[1:] if named else self.profile_name

    def read(self, now):
        self.agent_name = self.read_persona_name()
        with open_readonly(self.path) as db:
            recent = {row[0] for row in db.execute(
                "SELECT id FROM sessions ORDER BY started_at DESC LIMIT ?", (RECENT_SESSIONS,))}
            recent |= {row[0] for row in db.execute(
                "SELECT session_id FROM messages ORDER BY id DESC LIMIT ?", (RECENT_MESSAGES,))}
            sessions = [self.read_session(db, session_id) for session_id in recent]
            usage = db.execute(
                "SELECT session_id, model, billing_provider, billing_base_url, billing_mode, task, first_seen, last_seen,"
                " api_call_count, coalesce(nullif(actual_cost_usd, 0), estimated_cost_usd, 0),"
                " input_tokens + output_tokens + cache_read_tokens + cache_write_tokens"
                " FROM session_model_usage").fetchall()
            for row in usage:
                key, last_seen, totals = row[:6], row[7], row[8:]
                kept_seconds = HISTORY_SECONDS if is_direct(key) else CREW_SECONDS
                if last_seen > now - kept_seconds:
                    self.add_usage(db, key, *row[6:])
                else:
                    self.sent_usage[key] = last_seen, *totals
        self.sessions = [session for session in sessions if session]

    def add_usage(self, db, key, first_seen, last_seen, calls, cost, tokens):
        sent_until, sent_calls, sent_cost, sent_tokens = self.sent_usage.get(key, (None, 0, 0, 0))
        count = calls - sent_calls
        if count <= 0:
            return
        # Hermes keeps totals with a first and a last time only; its answers give the real times of the calls between.
        answers = [row[0] for row in db.execute(
            "SELECT timestamp FROM messages WHERE session_id = ? AND role = 'assistant'"
            " AND timestamp > ? AND timestamp < ? ORDER BY timestamp LIMIT ?",
            (key[0], (sent_until or first_seen) + 1, last_seen - 1, max(count - 2, 0) if sent_until is None else count - 1))]
        times = ([first_seen] if sent_until is None and count > 1 else []) + answers + [last_seen]
        self.sent_usage[key] = last_seen, calls, cost, tokens
        each, extra = divmod(tokens - sent_tokens, len(times))
        rows = [
            request_row(at, (cost - sent_cost) / len(times), each + (extra if index == 0 else 0))
            for index, at in enumerate(times)]
        if is_direct(key):
            self.new_requests += rows
        for at, _, row_tokens in rows:
            self.token_buckets[int(at // CREW_BUCKET_SECONDS) * CREW_BUCKET_SECONDS] += row_tokens

    def crew_member(self, now):
        self.token_buckets = Counter({at: tokens for at, tokens in self.token_buckets.items() if at > now - CREW_SECONDS})
        return {"name": self.agent_name, "tokens": None if self.failing else sorted(self.token_buckets.items())}

    @staticmethod
    def read_session(db, session_id):
        row = db.execute(
            "SELECT title, model, started_at, ended_at IS NOT NULL, last_activity_at, last_activity_description"
            " FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if row is None:
            return None
        title, model, started_at, ended, touched_at, label = row
        newest = db.execute(
            "SELECT timestamp, role, tool_name, CASE WHEN json_valid(tool_calls)"
            " THEN json_extract(tool_calls, '$[#-1].function.name') END FROM messages"
            " WHERE session_id = ? AND role <> 'session_meta' ORDER BY timestamp DESC, id DESC LIMIT 1",
            (session_id,)).fetchone()
        message_at, role, tool_name, pending_tool = newest or (started_at, "user", None, None)
        turn = db.execute(
            "SELECT timestamp FROM messages WHERE session_id = ? AND role = 'user' ORDER BY timestamp DESC LIMIT 1",
            (session_id,)).fetchone()
        if model == HERMES_ROUTER_ALIAS:
            model = None
        return Session(
            session_id, title, model, started_at, turn[0] if turn else started_at, bool(ended), message_at, role,
            finished_tool=tool_name if role == "tool" else None, pending_tool=pending_tool,
            label=label_activity(label), label_at=touched_at or 0)

    def agents(self, now):
        live = sorted((s for s in self.sessions if is_live(s.activity(now))), key=lambda s: (s.started_at, s.id))
        shown = live[:MAX_AGENTS_PER_PROFILE] or self.resting_session(now)
        return [
            farm_agent(
                self.agent_id if index == 0 else f"{self.agent_id}:{session.id}", "hermes", self.agent_name,
                session._replace(title=self.kanban.task_title(session.title)), session.activity(now))
            for index, session in enumerate(shown)]

    def resting_session(self, now):
        kanban_session = self.kanban.run_session(self.profile, now) or self.kanban.recent_failure(self.profile, now)
        if kanban_session:
            return [kanban_session]
        return [max(self.sessions, key=lambda s: s.last_active_at)] if self.sessions else []


class OpenCodeSource(Source):
    def __init__(self, path):
        super().__init__("opencode", path)
        self.session = None
        self.sent_rows = None

    def read(self, now):
        with open_readonly(self.path) as db:
            session = self.read_latest_session(db)
            window = HISTORY_SECONDS if self.sent_rows is None else OPENCODE_LATE_COMPLETION_SECONDS
            rows = db.execute(
                "SELECT DISTINCT time_created / 1000.0, json_extract(data, '$.cost'),"
                " coalesce(json_extract(data, '$.tokens.input'), 0) + coalesce(json_extract(data, '$.tokens.output'), 0)"
                " + coalesce(json_extract(data, '$.tokens.reasoning'), 0)"
                " + coalesce(json_extract(data, '$.tokens.cache.read'), 0)"
                " + coalesce(json_extract(data, '$.tokens.cache.write'), 0)"
                " FROM session_message WHERE time_created > ? AND type = 'assistant'"
                " AND json_extract(data, '$.model.providerID') = 'commandcode'"
                " AND json_extract(data, '$.time.completed') IS NOT NULL ORDER BY time_created",
                ((now - window) * 1000,)).fetchall()
        self.session = session
        # A forked session copies its parent's messages under new ids, so the values identify a request.
        already_sent = self.sent_rows or set()
        self.new_requests += [request_row(*row) for row in rows if row not in already_sent]
        self.sent_rows = set(rows)

    @staticmethod
    def read_latest_session(db):
        row = db.execute(
            "SELECT id, title, json_extract(model, '$.id'), time_created / 1000.0, time_updated / 1000.0"
            " FROM session_v2 ORDER BY time_updated DESC LIMIT 1").fetchone()
        if row is None:
            return None
        session_id, title, model, created_at, updated_at = row
        newest = db.execute(
            "SELECT type, json_extract(data, '$.finish'), json_extract(data, '$.time.completed') IS NOT NULL,"
            " json_extract(data, '$.content[#-1].name'), json_extract(data, '$.content[#-1].state.status')"
            " FROM session_message WHERE session_id = ? AND type IN ('assistant', 'user') ORDER BY seq DESC LIMIT 1",
            (session_id,)).fetchone()
        turn = db.execute(
            "SELECT time_created / 1000.0 FROM session_message WHERE session_id = ? AND type = 'user'"
            " ORDER BY seq DESC LIMIT 1", (session_id,)).fetchone()
        role, finish, completed, tool, tool_status = newest or ("user", None, False, None, None)
        answered = completed and finish != "tool-calls"
        tool_done = tool_status in ("completed", "error")
        return Session(
            session_id, title, model, created_at, turn[0] if turn else created_at, False, updated_at,
            "assistant" if role == "assistant" and answered else "user",
            finished_tool=tool if tool_done else None,
            pending_tool=tool if tool and not tool_done and not answered else None,
            failed=finish == "error")

    def agents(self, now):
        if self.session is None or now - self.session.last_active_at > OPENCODE_VISIBLE_SECONDS:
            return []
        return [farm_agent("vps:opencode", "opencode", "OpenCode", self.session, self.session.activity(now))]


class NineRouterSource(Source):
    def __init__(self, path):
        super().__init__("9router", path)
        self.last_id = 0

    def read(self, now):
        cutoff = datetime.fromtimestamp(now - HISTORY_SECONDS, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
        with open_readonly(self.path) as db:
            newest_id = db.execute("SELECT max(id) FROM usageHistory").fetchone()[0] or 0
            rows = db.execute(
                "SELECT timestamp, cost, promptTokens + completionTokens FROM usageHistory"
                " WHERE id > ? AND id <= ? AND timestamp >= ? AND +provider = 'commandcode' ORDER BY id",
                (self.last_id, newest_id, cutoff)).fetchall()
        self.new_requests += [request_row(iso_to_epoch(at), cost, tokens) for at, cost, tokens in rows]
        self.last_id = newest_id


class QuotaSource(Source):
    def __init__(self, folder):
        super().__init__("quota", folder / "latest.json")
        self.live_path = folder / "live.json"
        self.quota = None

    def current_signature(self):
        return file_signature(self.path), file_signature(self.live_path)

    def read(self, now):
        self.quota = None
        paths = [path for path in (self.path, self.live_path) if path.exists()] or [self.path]
        quotas = [parse_quota(json.loads(path.read_text(encoding="utf-8"))) for path in paths]
        self.quota = max(filter(None, quotas), key=lambda quota: quota["generatedAt"], default=None)


def parse_quota(snapshot):
    commandcode = snapshot.get("commandcode") or {}
    if commandcode.get("ok") is not True:
        return None
    quotas = commandcode["quotas"]
    return {
        "generatedAt": whole(iso_to_epoch(snapshot["generated_at"])),
        "plan": commandcode.get("plan"),
        "windows": [
            {"id": window_id, "used": quotas[key]["used"], "total": quotas[key]["total"],
             "resetsAt": whole(iso_to_epoch(quotas[key].get("resetAt")))}
            for window_id, key in QUOTA_WINDOWS.items() if key in quotas],
    }


def iso_to_epoch(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp() if text else None


def request_row(at, cost, tokens):
    return [round(at, 1), round(cost or 0, 6), int(tokens or 0)]


def cpu_percent(before, after):
    user, nice, system, idle, iowait, irq, softirq, steal = (new - old for old, new in zip(before, after))
    working = (user, nice, system, irq, softirq, steal)
    # The two resting counters of Linux may go back a little, the others only do after a reset.
    busy, resting = sum(working), max(idle, 0) + max(iowait, 0)
    if min(working) < 0 or busy + resting == 0:
        return None
    return round(100 * busy / (busy + resting), 1)


def system_disk():
    disk = os.statvfs("/")
    used = (disk.f_blocks - disk.f_bfree) * disk.f_frsize
    return [used, used + disk.f_bavail * disk.f_frsize]


class LoadSource:
    def __init__(self, proc, disk):
        self.proc = proc
        self.disk = disk
        self.cpu_times = None
        self.load = None

    def poll(self):
        before, self.cpu_times, self.load = self.cpu_times, None, None
        try:
            self.load = self.read(before)
        except Exception:
            self.cpu_times = None

    def read(self, before):
        cpu_lines = [line.split() for line in (self.proc / "stat").read_text().splitlines() if line.startswith("cpu")]
        self.cpu_times = [int(field) for field in cpu_lines[0][1:9]]
        memory = {name: int(rest.split()[0]) * 1024 for name, rest in
                  (line.split(":") for line in (self.proc / "meminfo").read_text().splitlines())}
        total, swap = memory["MemTotal"], memory["SwapTotal"]
        return {
            "cpu": cpu_percent(before, self.cpu_times) if before else None,
            "cores": len(cpu_lines) - 1,
            "memory": [total - min(memory["MemAvailable"], total), total],
            "swap": [swap - memory["SwapFree"], swap] if swap else None,
            "disk": self.disk(),
            "uptimeSeconds": int(float((self.proc / "uptime").read_text().split()[0])),
        }


class Collector:
    def __init__(self, hermes_home=HERMES_HOME, ninerouter_db=NINEROUTER_DB, opencode_db=OPENCODE_DB, proc=PROC, disk=system_disk):
        self.hermes_home = hermes_home
        self.kanban = KanbanSource(hermes_home / "kanban.db")
        self.hermes = {"default": HermesSource("default", hermes_home / "state.db", self.kanban)}
        self.opencode = OpenCodeSource(opencode_db)
        self.ninerouter = NineRouterSource(ninerouter_db)
        self.quota = QuotaSource(hermes_home / "cache" / "quota")
        self.machine = LoadSource(proc, disk)
        self.last_sent = None

    def find_profiles(self):
        self.hermes = {name: source for name, source in self.hermes.items() if name == "default" or source.path.parent.exists()}
        for path in sorted(self.hermes_home.glob("profiles/*/state.db")):
            if path.parent.name not in self.hermes:
                self.hermes[path.parent.name] = HermesSource(path.parent.name, path, self.kanban)

    def tell_namesakes_apart(self):
        taken = set()
        for source in self.hermes.values():
            if source.agent_name in taken:
                source.agent_name = source.profile_name
            taken.add(source.agent_name)

    def tick(self, now):
        self.find_profiles()
        sources = [self.kanban, *self.hermes.values(), self.opencode, self.ninerouter, self.quota]
        for source in sources:
            source.poll(now)
        self.machine.poll()
        self.tell_namesakes_apart()
        agents = [agent for source in sources for agent in source.poll_agents(now)]
        failing = [source.name for source in sources if source.failing] + ([] if self.machine.load else ["load"])
        crew = [source.crew_member(now) for source in self.hermes.values()]
        requests = sorted(request for source in sources for request in source.take_requests())
        state = (failing, agents, crew, self.quota.quota)
        if state == self.last_sent and not requests:
            return None
        self.last_sent = state
        return {"type": "snapshot", "at": round(now, 1), "failing": failing, "load": self.machine.load, "agents": agents,
                "crew": crew, "commandcode": {"quota": self.quota.quota, "requests": requests}}

    def heartbeat(self, now):
        return {"type": "heartbeat", "at": round(now, 1), "failing": self.last_sent[0], "load": self.machine.load}


def emit(message):
    try:
        sys.stdout.write(json.dumps(message, separators=(",", ":")) + "\n")
        sys.stdout.flush()
    except OSError:
        os._exit(0)


def main():
    collector = Collector()
    while True:
        now = time.time()
        emit(collector.tick(now) or collector.heartbeat(now))
        time.sleep(TICK_SECONDS)


if __name__ == "__main__":
    main()

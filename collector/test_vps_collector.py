import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import vps_collector as vc

NOW = 1_798_484_565.0
SECRET_TEXT = "SECRET-MESSAGE-TEXT"
SECRET_KEY = "sk-SECRET-API-KEY"


def iso(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{int(epoch % 1 * 1000):03d}Z"


def session(**changes):
    base = dict(id="s", title="t", model=None, started_at=NOW - 100, turn_started_at=NOW - 60, ended=False,
                message_at=NOW - 1, role="user")
    return vc.Session(**{**base, **changes})


class ActivityMapping(unittest.TestCase):
    def test_real_tool_names(self):
        expected = {
            "terminal": "running", "execute_code": "running", "process": "running", "mcp__jev__jev_evaluate": "running",
            "read_file": "reading", "skill_view": "reading", "mcp__d365fo__d365fo_get_object": "reading",
            "mcp__notion__API_retrieve_a_page": "reading", "search_files": "searching", "web_extract": "searching",
            "browser_navigate": "searching", "mcp__notion__API_query_data_source": "searching",
            "session_search": "searching", "patch": "coding", "write_file": "coding", "delegate_task": "delegating",
            "kanban_complete": "delegating", "memory": "writing", "send_message": "writing",
            "mcp__notion__API_patch_page": "writing", "clarify": "waiting",
        }
        self.assertEqual(expected, {name: vc.tool_activity(name) for name in expected})

    def test_live_labels(self):
        expected = {
            "waiting for user approval (30s elapsed)": "waiting", "waiting for user clarify response": "waiting",
            "executing tool: write_file": "coding", "executing 2 tools concurrently: read_file, terminal": "reading",
            "terminal command running (30s elapsed)": "running", "execute_code running (100s elapsed)": "running",
            "receiving stream response": "thinking", "": None, None: None,
        }
        self.assertEqual(expected, {label: vc.label_activity(label) for label in expected})

    def test_session_lifecycle(self):
        self.assertEqual("thinking", session().activity(NOW))
        self.assertEqual("coding", session(role="assistant", pending_tool="patch").activity(NOW))
        self.assertEqual("running", session(role="tool", finished_tool="terminal").activity(NOW))
        self.assertEqual("thinking", session(role="tool", finished_tool="terminal").activity(NOW + 60))
        self.assertEqual("thinking", session(role="tool", finished_tool="clarify").activity(NOW))
        self.assertEqual("idle", session(role="assistant").activity(NOW))
        self.assertEqual("sleeping", session(role="assistant").activity(NOW + 600))
        self.assertEqual("idle", session(role="assistant", pending_tool="patch", ended=True).activity(NOW))
        self.assertEqual("sleeping", session(role="assistant", pending_tool="terminal").activity(NOW + 86400))

    def test_heartbeat_label_keeps_a_long_tool_running(self):
        long_tool = session(role="assistant", pending_tool="terminal", message_at=NOW - 3000,
                            label="running", label_at=NOW - 20)
        self.assertEqual("running", long_tool.activity(NOW))

    def test_error_only_when_recent(self):
        failed = session(role="assistant", failed=True)
        self.assertEqual("error", failed.activity(NOW))
        self.assertEqual("sleeping", failed.activity(NOW + 700))


class Titles(unittest.TestCase):
    def test_only_secrets_are_removed(self):
        expected = {
            "Mail a.b@corp.com and/or n/a": "Mail a.b@corp.com and/or n/a",
            "Edit /etc/nixos/x.nix today": "Edit /etc/nixos/x.nix today",
            r"Read C:\Program Files\Client Corp\plan.docx now": r"Read C:\Program Files\Client Corp\plan.docx now",
            "Open https://me:Hunter2@box/a?sig=ab%2F1&x=1": "Open https://\u2026@box/a?sig=\u2026&x=1",
            "Call https://fn.site/api?code=abc==": "Call https://fn.site/api?code=\u2026",
            "Rotate AKIAIOSFODNN7EXAMPLE now": "Rotate \u2026 now",
            "Login pw=Hunter2!x fails": "Login \u2026 fails",
        }
        self.assertEqual(expected, {title: vc.clean_title(title) for title in expected})

    def test_a_huge_title_is_cleaned_at_once(self):
        started = time.perf_counter()
        vc.clean_title("x" * 50_000)
        self.assertLess(time.perf_counter() - started, 1)

    def test_length_is_capped(self):
        self.assertEqual(80, len(vc.clean_title("x" * 300)))


class Quota(unittest.TestCase):
    SNAPSHOT = {
        "generated_at": "2026-12-28T17:00:13+00:00",
        "commandcode": {"ok": True, "plan": "GOAT", "quotas": {
            "Credits": {"used": 29.4, "total": 70, "resetAt": "2027-01-22T04:23:30.000Z"},
            "Session (5h)": {"used": 0.07, "total": 14, "resetAt": "2026-12-28T20:00:24.527Z"},
            "Weekly": {"used": 29.4, "total": 35, "resetAt": None}}}}

    def test_official_snapshot(self):
        self.assertEqual({
            "generatedAt": 1798477213, "plan": "GOAT", "windows": [
                {"id": "five_hour", "used": 0.07, "total": 14, "resetsAt": 1798488024},
                {"id": "seven_day", "used": 29.4, "total": 35, "resetsAt": None},
                {"id": "month", "used": 29.4, "total": 70, "resetsAt": 1800591810}]}, vc.parse_quota(self.SNAPSHOT))

    def test_not_ok_is_null(self):
        self.assertIsNone(vc.parse_quota({"generated_at": "x", "commandcode": {"ok": False}}))
        self.assertIsNone(vc.parse_quota({}))


class CpuPercent(unittest.TestCase):
    BEFORE = [1000, 100, 1000, 9000, 500, 10, 20, 30]

    def percent(self, *changes):
        return vc.cpu_percent(self.BEFORE, [old + change for old, change in zip(self.BEFORE, changes)])

    def test_everything_but_idle_and_iowait_is_work(self):
        self.assertEqual(30.0, self.percent(10, 5, 5, 60, 10, 2, 3, 5))
        self.assertEqual(33.3, self.percent(1, 0, 0, 2, 0, 0, 0, 0))
        self.assertEqual(0.0, self.percent(0, 0, 0, 100, 100, 0, 0, 0))

    def test_counters_that_go_backwards_never_give_an_impossible_percentage(self):
        self.assertEqual(100.0, self.percent(10, 0, 0, 0, -5, 0, 0, 0))
        self.assertEqual(10.0, self.percent(10, 0, 0, 90, -50, 0, 0, 0))
        self.assertIsNone(self.percent(-10, 0, 30, 90, 0, 0, 0, 0))
        self.assertIsNone(vc.cpu_percent(self.BEFORE, [1] * 8))
        self.assertIsNone(self.percent(*[0] * 8))


class FakeVps(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.hermes_home = self.root / "hermes"
        for path in (self.hermes_home, self.hermes_home / "profiles" / "atlas"):
            path.mkdir(parents=True)
            self.write(path / "state.db", """
                CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, model TEXT, started_at REAL, ended_at REAL,
                    last_activity_at REAL, last_activity_description TEXT);
                CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT,
                    tool_calls TEXT, tool_name TEXT, timestamp REAL);
                CREATE TABLE session_model_usage (session_id TEXT, model TEXT, billing_provider TEXT, billing_base_url TEXT,
                    billing_mode TEXT, task TEXT, api_call_count INTEGER, input_tokens INTEGER, output_tokens INTEGER,
                    cache_read_tokens INTEGER, cache_write_tokens INTEGER, estimated_cost_usd REAL, actual_cost_usd REAL,
                    first_seen REAL, last_seen REAL)""")
        self.write(self.hermes_home / "kanban.db", """
            CREATE TABLE tasks (id TEXT, title TEXT, body TEXT);
            CREATE TABLE task_runs (id INTEGER PRIMARY KEY, profile TEXT, task_id TEXT, status TEXT, outcome TEXT,
                started_at REAL, ended_at REAL, last_heartbeat_at REAL, claim_expires REAL)""")
        self.write(self.root / "9router.sqlite", """
            CREATE TABLE usageHistory (id INTEGER PRIMARY KEY, timestamp TEXT, provider TEXT, apiKey TEXT,
                promptTokens INTEGER, completionTokens INTEGER, cost REAL)""")
        self.write(self.root / "opencode.db", """
            CREATE TABLE session_v2 (id TEXT, title TEXT, model TEXT, time_created INTEGER, time_updated INTEGER);
            CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER,
                data TEXT)""")
        self.proc = self.root / "proc"
        self.proc.mkdir()
        self.set_cpu(100, 900)
        self.set_memory(swap_total=2048)
        (self.proc / "uptime").write_text("188168.42 700000.10\n")
        self.collector = vc.Collector(self.hermes_home, self.root / "9router.sqlite", self.root / "opencode.db",
                                      self.proc, lambda: [91, 159])

    def set_cpu(self, user, idle):
        (self.proc / "stat").write_text(f"cpu  {user} 0 0 {idle} 0 0 0 0 7 0\ncpu0 1 0 0 1 0 0 0 0 0 0\ncpu1 1 0 0 1 0 0 0 0 0 0\n"
                                        "intr 5 0\nctxt 9\n")

    def set_memory(self, swap_total):
        (self.proc / "meminfo").write_text(f"MemTotal:   8000 kB\nMemFree:   100 kB\nMemAvailable:   5000 kB\nHugePages_Total:   0\n"
                                           f"SwapTotal:   {swap_total} kB\nSwapFree:   {swap_total // 2} kB\n")

    def test_the_load_is_in_every_line_and_alone_makes_no_snapshot(self):
        first = self.collector.tick(NOW)
        self.assertEqual({"cpu": None, "cores": 2, "memory": [3000 * 1024, 8000 * 1024], "swap": [1024 * 1024, 2048 * 1024],
                          "disk": [91, 159], "uptimeSeconds": 188168}, first["load"])
        self.set_cpu(150, 1050)
        self.set_memory(swap_total=0)
        self.assertIsNone(self.collector.tick(NOW + 2))
        load = self.collector.heartbeat(NOW + 2)["load"]
        self.assertEqual((25.0, None), (load["cpu"], load["swap"]))

    def test_an_unreadable_load_is_null_and_named_while_the_others_go_on(self):
        self.collector.tick(NOW)
        healthy = (self.proc / "meminfo").read_text()
        (self.proc / "meminfo").write_text("nonsense\n")
        self.add_requests(NOW)
        line = self.collector.tick(NOW + 2)
        self.assertEqual((None, ["quota", "load"], 1), (line["load"], line["failing"], len(line["commandcode"]["requests"])))
        self.assertIsNone(self.collector.tick(NOW + 4))
        self.assertEqual((None, ["quota", "load"]), tuple(self.collector.heartbeat(NOW + 4)[key] for key in ("load", "failing")))
        (self.proc / "meminfo").write_text(healthy)
        self.set_cpu(200, 1000)
        line = self.collector.tick(NOW + 6)
        self.assertEqual((None, ["quota"]), (line["load"]["cpu"], line["failing"]))
        self.set_cpu(300, 1000)
        self.collector.tick(NOW + 8)
        self.assertEqual(100.0, self.collector.heartbeat(NOW + 8)["load"]["cpu"])

    def test_the_system_disk_counts_as_df_does(self):
        disk = mock.Mock(f_blocks=100, f_bfree=40, f_bavail=30, f_frsize=4096)
        with mock.patch.object(os, "statvfs", create=True, return_value=disk) as statvfs:
            self.assertEqual([60 * 4096, 90 * 4096], vc.system_disk())
        statvfs.assert_called_once_with("/")

    def write(self, path, script, *rows):
        with closing(sqlite3.connect(path)) as db:
            if rows:
                db.executemany(script, rows)
            else:
                db.executescript(script)
            db.commit()

    def add_requests(self, *epochs, provider="commandcode"):
        self.write(self.root / "9router.sqlite",
                   "INSERT INTO usageHistory (timestamp, provider, apiKey, promptTokens, completionTokens, cost)"
                   " VALUES (?, ?, ?, 100, 5, 0.25)", *[(iso(at), provider, SECRET_KEY) for at in epochs])

    def add_opencode_message(self, message_id, at, completed, provider="commandcode"):
        data = {"model": {"id": "m", "providerID": provider}, "cost": 0.5, "finish": "stop",
                "time": {"completed": 1} if completed else {}, "tokens": {"input": 3, "output": 4, "cache": {"read": 5}},
                "content": [{"type": "text", "text": SECRET_TEXT}]}
        self.write(self.root / "opencode.db", "INSERT INTO session_message VALUES (?, 'o', 'assistant', 1, ?, ?)",
                   (message_id, at * 1000, json.dumps(data)))

    def add_session(self, session_id, messages, title="Fix the barn", profile="profiles/atlas"):
        path = self.hermes_home / profile / "state.db"
        self.write(path, "INSERT INTO sessions VALUES (?, ?, 'hermes-agent', ?, NULL, NULL, NULL)",
                   (session_id, title, messages[0][0]))
        self.write(path, "INSERT INTO messages (session_id, timestamp, role, tool_name, tool_calls, content)"
                         " VALUES (?, ?, ?, ?, ?, ?)", *[(session_id, *message, SECRET_TEXT) for message in messages])

    def snapshot(self, now=NOW):
        return self.collector.tick(now)

    def requests(self, now=NOW):
        line = self.snapshot(now)
        return line["commandcode"]["requests"] if line else []

    def test_new_request_rows_are_sent_exactly_once(self):
        self.add_requests(NOW - 40 * 86400, NOW - 50, NOW - 10)
        self.add_requests(NOW - 10, provider="other")
        self.assertEqual([[NOW - 50, 0.25, 105], [NOW - 10, 0.25, 105]], self.requests())
        self.assertEqual([], self.requests())
        self.add_requests(NOW - 10, NOW - 10)
        self.assertEqual([[NOW - 10, 0.25, 105]] * 2, self.requests(NOW + 2))
        self.assertEqual([], self.requests(NOW + 4))

    def test_opencode_request_is_sent_when_it_completes(self):
        self.add_opencode_message("a", NOW - 20, completed=True)
        self.add_opencode_message("b", NOW - 30, completed=False)
        self.add_opencode_message("c", NOW - 20, completed=True, provider="other")
        self.assertEqual([[NOW - 20, 0.5, 12]], self.requests())
        self.write(self.root / "opencode.db", "DELETE FROM session_message WHERE id = 'b'")
        self.add_opencode_message("b", NOW - 30, completed=True)
        self.assertEqual([[NOW - 30, 0.5, 12]], self.requests(NOW + 2))
        self.assertEqual([], self.requests(NOW + 200))

    def test_copies_in_a_forked_opencode_session_are_not_sent(self):
        self.add_opencode_message("a", NOW - 20, completed=True)
        self.add_opencode_message("copy-of-a", NOW - 20, completed=True)
        self.assertEqual([[NOW - 20, 0.5, 12]], self.requests())
        self.add_opencode_message("late-copy-of-a", NOW - 20, completed=True)
        self.assertEqual([], self.requests(NOW + 2))

    def set_usage(self, calls, tokens, last_seen, url="https://api.commandcode.ai/provider/v1", actual_cost=0, first_seen=NOW - 90):
        path = self.hermes_home / "profiles" / "atlas" / "state.db"
        self.write(path, "DELETE FROM session_model_usage WHERE billing_base_url = ?", (url,))
        self.write(path, "INSERT INTO session_model_usage VALUES ('s', 'm', 'custom', ?, '', '', ?, ?, 1, 2, 3, 0, ?, ?, ?)",
                   (url, calls, tokens, actual_cost, first_seen, last_seen))

    def test_hermes_calls_straight_to_commandcode_are_sent_once_and_routed_ones_never(self):
        self.set_usage(9, 1000, NOW - 10, url="http://127.0.0.1:20128/v1")
        self.set_usage(3, 94, NOW - 10)
        self.assertEqual([[NOW - 90, 0, 50], [NOW - 10, 0, 50]], self.requests())
        self.assertEqual([], self.requests(NOW + 2))
        self.set_usage(4, 114, NOW + 3, actual_cost=0.5)
        self.assertEqual([[NOW + 3, 0.5, 20]], self.requests(NOW + 4))
        self.assertEqual([], self.requests(NOW + 200))

    def crew(self, now=NOW):
        self.collector.tick(now)
        return {member["name"]: member["tokens"] and sum(tokens for _, tokens in member["tokens"])
                for member in self.collector.last_sent[2]}

    def test_crew_tokens_count_every_hermes_call_once(self):
        self.assertEqual({"Hermes": [], "Atlas": []}, self.crew())
        self.set_usage(9, 994, NOW - 10, url="http://127.0.0.1:20128/v1")
        self.set_usage(3, 94, NOW - 10)
        self.assertEqual({"Hermes": [], "Atlas": 1100}, self.crew(NOW + 2))
        self.set_usage(10, 1994, NOW + 3, url="http://127.0.0.1:20128/v1")
        self.assertEqual({"Hermes": [], "Atlas": 2100}, self.crew(NOW + 4))
        self.assertEqual({"Hermes": [], "Atlas": 2100}, self.crew(NOW + 200))

    def test_crew_tokens_of_a_long_chat_land_on_the_times_of_its_answers(self):
        earlier, today = NOW - 20 * 3600, NOW - 60
        self.set_usage(4, 394, NOW - 10, url="http://127.0.0.1:20128/v1", first_seen=NOW - 40 * 3600)
        self.add_session("s", [(at, "assistant", None, None) for at in (NOW - 40 * 3600, earlier, today, NOW - 10)])
        buckets = dict(self.snapshot()["crew"][1]["tokens"])
        self.assertEqual({int(at // 900) * 900 for at in (earlier, today, NOW - 10)}, set(buckets))
        self.assertEqual(300, sum(buckets.values()))

    def test_a_chat_that_resumes_after_days_counts_only_its_growth(self):
        router, idle_since = "http://127.0.0.1:20128/v1", NOW - 60 * 3600
        self.add_session("s", [(idle_since - at, "assistant", None, None) for at in range(50, 0, -1)])
        self.set_usage(51, 4_000_000, idle_since, url=router, first_seen=idle_since - 60)
        self.assertEqual([], self.crew()["Atlas"])
        self.set_usage(52, 4_300_000, NOW + 3, url=router, first_seen=idle_since - 60)
        self.assertEqual(300_000, self.crew(NOW + 4)["Atlas"])

    def test_profiles_with_the_same_persona_name_stay_apart(self):
        for folder in (".", "profiles/atlas"):
            (self.hermes_home / folder / "SOUL.md").write_text("You are Igris, the first.", encoding="utf-8")
            self.add_session("s", [(NOW - 20, "user", None, None)], profile=folder)
        line = self.snapshot()
        self.assertEqual(["Igris", "Atlas"], [member["name"] for member in line["crew"]])
        self.assertEqual(["Igris", "Atlas"], [agent["name"] for agent in line["agents"]])

    def test_crew_tokens_are_unknown_while_the_profile_cannot_be_read(self):
        self.set_usage(3, 94, NOW - 10)
        self.assertEqual(100, self.crew()["Atlas"])
        path = self.hermes_home / "profiles/atlas/state.db"
        healthy = path.read_bytes()
        path.write_bytes(b"this is not a database at all" * 50)
        self.assertEqual({"Hermes": [], "Atlas": None}, self.crew(NOW + 2))
        path.write_bytes(healthy)
        self.assertEqual(100, self.crew(NOW + 60)["Atlas"])

    def test_names_come_from_the_persona_file_and_nothing_else_of_it_is_sent(self):
        (self.hermes_home / "SOUL.md").write_text(
            f"# igris: mastermind\n\nYou are a helper of sorts.\nYou are Igris, the right hand. {SECRET_TEXT}\n", encoding="utf-8")
        (self.hermes_home / "profiles/atlas/SOUL.md").write_text("You are atlas, the architect.", encoding="utf-8")
        self.add_session("s", [(NOW - 20, "user", None, None)], profile=".")
        line = self.snapshot()
        self.assertEqual(["Igris", "Atlas"], [member["name"] for member in line["crew"]])
        self.assertEqual([("vps:hermes", "Igris")], [(agent["id"], agent["name"]) for agent in line["agents"]])
        self.assertNotIn(SECRET_TEXT, json.dumps(line))
        (self.hermes_home / "SOUL.md").write_text("Be kind.", encoding="utf-8")
        self.assertEqual({"Hermes", "Atlas"}, set(self.crew(NOW + 200)))

    def test_parallel_sessions_get_distinct_ids_up_to_the_cap(self):
        for index in range(6):
            self.add_session(f"s{index}", [(NOW - 20 + index, "user", None, None)])
        agents = [agent for agent in self.snapshot()["agents"] if agent["name"] == "Atlas"]
        self.assertEqual(["vps:hermes:atlas"] + [f"vps:hermes:atlas:s{i}" for i in (1, 2, 3)],
                         [agent["id"] for agent in agents])

    def test_pending_tool_and_kanban_title(self):
        self.write(self.hermes_home / "kanban.db", "INSERT INTO tasks VALUES ('t_ab12cd34', 'Paint the fence', ?)",
                   (SECRET_TEXT,))
        calls = json.dumps([{"function": {"name": "patch", "arguments": SECRET_TEXT}}])
        self.add_session("k", [(NOW - 90, "user", None, None), (NOW - 5, "assistant", None, calls)],
                         title="Work kanban task t_ab12cd34 #2")
        agent = self.snapshot()["agents"][0]
        self.assertEqual(("Paint the fence", "coding", NOW - 90, NOW - 5, None),
                         tuple(agent[key] for key in ("title", "activity", "since", "lastActiveAt", "model")))

    def test_running_and_failed_kanban_runs(self):
        self.write(self.hermes_home / "kanban.db", "INSERT INTO tasks VALUES ('t_1', 'Water crops', '')", ())
        insert = ("INSERT INTO task_runs (profile, task_id, status, outcome, started_at, ended_at, last_heartbeat_at)"
                  " VALUES (?, 't_1', ?, ?, ?, ?, ?)")
        self.write(self.hermes_home / "kanban.db", insert, ("atlas", "running", None, NOW - 900, None, NOW - 30),
                   ("default", "crashed", "crashed", NOW - 900, NOW - 60, None))
        self.assertEqual([("Hermes", "error"), ("Atlas", "thinking")],
                         [(agent["name"], agent["activity"]) for agent in self.snapshot()["agents"]])
        later = self.snapshot(NOW + 700)
        self.assertEqual([],
                         [(agent["name"], agent["activity"]) for agent in later["agents"]])

    def test_output_never_contains_message_content_or_keys(self):
        calls = json.dumps([{"function": {"name": "terminal", "arguments": SECRET_TEXT}}])
        self.add_session("a", [(NOW - 9, "user", None, None), (NOW - 5, "assistant", None, calls)])
        self.add_session("b", [(NOW - 9, "user", None, None), (NOW - 5, "tool", "terminal", None)], profile=".")
        self.write(self.root / "opencode.db", "INSERT INTO session_v2 VALUES ('o', 'Plan', '{\"id\":\"m\"}', ?, ?)",
                   (NOW * 1000, NOW * 1000))
        self.add_opencode_message("a", NOW - 1, completed=True)
        self.add_requests(NOW - 3)
        output = json.dumps(self.collector.tick(NOW))
        self.assertEqual(3, output.count('"activity"'))
        self.assertNotIn(SECRET_TEXT, output)
        self.assertNotIn(SECRET_KEY, output)

    def test_a_broken_source_is_in_every_line_until_it_works_again(self):
        self.add_requests(NOW - 3)
        kanban = self.hermes_home / "kanban.db"
        healthy = kanban.read_bytes()
        kanban.write_bytes(b"this is not a database at all" * 50)
        line = self.collector.tick(NOW)
        self.assertEqual(["kanban", "quota"], line["failing"])
        self.assertEqual(1, len(line["commandcode"]["requests"]))
        self.assertNotIn(str(self.root), json.dumps(line))
        for later in (NOW + 60, NOW + 3600):
            self.assertIsNone(self.collector.tick(later))
            self.assertEqual(["kanban", "quota"], self.collector.heartbeat(later)["failing"])
        kanban.write_bytes(healthy)
        self.assertEqual(["quota"], self.collector.tick(NOW + 7200)["failing"])
        self.assertEqual(["quota"], self.collector.heartbeat(NOW + 7202)["failing"])

    def test_a_source_that_may_not_be_entered_does_not_stop_the_others(self):
        self.add_session("s", [(NOW - 20, "user", None, None)])
        real_stat = Path.stat

        def stat(path, **options):
            if path.name.startswith("9router"):
                raise PermissionError(13, "Permission denied")
            return real_stat(path, **options)

        with mock.patch.object(Path, "stat", stat):
            line = self.snapshot()
        self.assertEqual(["9router", "quota"], line["failing"])
        self.assertEqual(["Atlas"], [agent["name"] for agent in line["agents"]])
        self.assertEqual(["quota"], self.snapshot(NOW + 60)["failing"])

    def test_agents_that_cannot_be_shown_do_not_stop_the_others(self):
        self.add_session("s", [(NOW - 20, "user", None, None)])
        with mock.patch.object(self.collector.opencode, "agents", side_effect=TypeError("odd row")):
            line = self.snapshot()
        self.assertEqual(["opencode", "quota"], line["failing"])
        self.assertEqual(["Atlas"], [agent["name"] for agent in line["agents"]])

    def test_a_source_locked_before_its_first_read_counts_as_failing(self):
        with closing(sqlite3.connect(self.root / "9router.sqlite", isolation_level=None)) as writer:
            writer.execute("PRAGMA locking_mode = EXCLUSIVE")
            writer.execute("BEGIN EXCLUSIVE")
            self.assertIn("9router", self.snapshot()["failing"])
        self.assertNotIn("9router", self.snapshot(NOW + 2)["failing"])

    def test_agents_are_back_as_soon_as_their_data_is_repaired(self):
        self.add_session("s", [("odd", "user", None, None)])
        self.assertIn("hermes:atlas", self.snapshot()["failing"])
        self.assertIn("hermes:atlas", self.collector.last_sent[0])
        self.write(self.hermes_home / "profiles/atlas/state.db", "UPDATE messages SET timestamp = ?", (NOW,))
        line = self.snapshot(NOW + 2)
        self.assertNotIn("hermes:atlas", line["failing"])
        self.assertEqual(["Atlas"], [agent["name"] for agent in line["agents"]])

    def test_a_deleted_profile_is_forgotten(self):
        self.collector.tick(NOW)
        shutil.rmtree(self.hermes_home / "profiles/atlas")
        self.collector.tick(NOW + 2)
        self.assertNotIn("hermes:atlas", self.collector.last_sent[0])

    def test_direct_hermes_calls_keep_their_real_times(self):
        messages = [(at, "assistant", None, None) for at in (NOW - 90, NOW - 30, NOW - 10)]
        self.set_usage(3, 84, NOW - 10)
        self.add_session("s", messages)
        self.assertEqual([[NOW - 90, 0, 30], [NOW - 30, 0, 30], [NOW - 10, 0, 30]], self.requests())

    def test_locked_database_is_retried_before_it_counts_as_failing(self):
        self.collector.tick(NOW)
        self.add_requests(NOW)
        with closing(sqlite3.connect(self.root / "9router.sqlite", isolation_level=None)) as writer:
            writer.execute("BEGIN EXCLUSIVE")
            self.assertIsNone(self.collector.tick(NOW + 2))
            writer.execute("ROLLBACK")
        self.assertEqual(1, len(self.requests(NOW + 4)))

    def test_quota_file_is_read_again_after_it_changes(self):
        path = self.hermes_home / "cache" / "quota" / "latest.json"
        path.parent.mkdir(parents=True)
        path.write_text(json.dumps(Quota.SNAPSHOT), encoding="utf-8")
        self.assertEqual("GOAT", self.snapshot()["commandcode"]["quota"]["plan"])
        path.write_text('{"commandcode": {"ok": false}}', encoding="utf-8")
        self.assertIsNone(self.snapshot(NOW + 2)["commandcode"]["quota"])

    def test_the_newest_good_quota_file_wins(self):
        folder = self.hermes_home / "cache" / "quota"
        folder.mkdir(parents=True)

        def write(name, generated_at, ok=True):
            commandcode = {**Quota.SNAPSHOT["commandcode"], "ok": ok}
            (folder / name).write_text(json.dumps({"generated_at": generated_at, "commandcode": commandcode}), encoding="utf-8")

        def shown(now):
            self.collector.tick(now)
            return self.collector.quota.quota["generatedAt"]

        write("latest.json", "2026-12-28T17:00:00+00:00")
        self.assertEqual(1798477200, shown(NOW))
        write("live.json", "2026-12-28T17:05:00+00:00")
        self.assertEqual(1798477500, shown(NOW + 2))
        write("latest.json", "2026-12-28T21:00:00+00:00")
        self.assertEqual(1798491600, shown(NOW + 4))
        write("latest.json", "2026-12-28T21:00:00+00:00", ok=False)
        self.assertEqual(1798477500, shown(NOW + 6))
        (folder / "latest.json").unlink()
        self.assertEqual(1798477500, shown(NOW + 8))
        self.assertNotIn("quota", self.collector.last_sent[0])


class Script(unittest.TestCase):
    def test_the_script_runs_from_stdin_and_ends_when_stdout_breaks(self):
        source = Path(vc.__file__).read_text(encoding="utf-8")
        faster = source.replace("TICK_SECONDS = 2", "TICK_SECONDS = 0.05")
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        script = subprocess.Popen([sys.executable, "-u", "-"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  env={**os.environ, "HOME": home.name, "USERPROFILE": home.name})
        self.addCleanup(script.kill)
        script.stdin.write(faster.encode())
        script.stdin.close()
        self.assertEqual(["snapshot", "heartbeat", "heartbeat"], [json.loads(script.stdout.readline())["type"] for _ in range(3)])
        script.stdout.close()
        self.assertEqual(0, script.wait(timeout=10))


if __name__ == "__main__":
    unittest.main()

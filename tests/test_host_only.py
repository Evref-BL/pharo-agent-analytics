"""An agent host's spans alone, by the GenAI conventions: every call the host
made, Pharo's or not, with its real times and the content it captured. And a
host's span of a call that a tool's span also recorded, which stays one call."""

import datetime
import json

import pytest

from pharo_agent_analytics import cli, ocel, report, store
from test_everything_exported import span
from test_full_telemetry import attrs, request as image_request, image_span, T0, SECOND


def tool(trace, span_id, name, start_ms, ms, parent, session, error=None, message=None, **arguments):
    extra = {"gen_ai.tool.call.arguments": json.dumps(arguments)} if arguments else {}
    if error:
        extra["error.type"] = error
    doc = span(trace, span_id, f"execute_tool {name}", start_ms, ms, parent=parent, **{
        "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": name, "gen_ai.tool.call.id": "call-" + span_id,
        "session.id": session, **extra})
    if error:
        doc["status"] = {"code": 2, "message": message or error}
    return doc


def turn(trace, session, start_ms, agent="main"):
    return [
        span(trace, trace + "-root", f"invoke_agent {agent}", start_ms, 60_000, **{
            "gen_ai.operation.name": "invoke_agent", "gen_ai.agent.name": agent, "session.id": session}),
        span(trace, trace + "-chat", "chat model-y", start_ms, 0, parent=trace + "-root", **{
            "gen_ai.operation.name": "chat", "gen_ai.request.model": "model-y", "gen_ai.provider.name": "acme",
            "gen_ai.usage.input_tokens": 500, "gen_ai.usage.output_tokens": 20, "session.id": session}),
    ]


def host_request(spans):
    return {"resourceSpans": [{
        "resource": {"attributes": attrs(**{"service.name": "agent-host", "service.version": "3.3.0"})},
        "scopeSpans": [{"scope": {"name": "transcripts"}, "spans": spans}]}]}


def host_only():
    main, sub = "session-a", "session-a/helper"
    return [host_request(
        turn("t1", main, 0)
        + [tool("t1", "a", "mcp__pharo__evaluate", 1_000, 300, "t1-root", main, error="exception",
                message="Evaluation failed during execution (ZeroDivide)", code="1/0"),
           tool("t1", "b", "mcp__pharo__evaluate", 2_000, 300, "t1-root", main, code="1/1"),
           tool("t1", "c", "shell", 3_000, 900, "t1-root", main, error="timeout", command="sleep 9"),
           tool("t1", "d", "read_file", 5_000, 50, "t1-root", main, path="a.st")]
        + turn("t2", sub, 2_500, agent="helper")
        + [tool("t2", "e", "mcp__pharo__class_get", 2_600, 100, "t2-root", sub, className="Object")])]


def load(tmp_path, requests):
    path = tmp_path / "export.jsonl"
    path.write_text("".join(json.dumps(r) + "\n" for r in requests))
    database = tmp_path / "spans.duckdb"
    assert cli.main(["--database", str(database), "load", str(path)]) == 0
    connection = store.connect(database)
    store.build_model(connection)
    return connection


@pytest.fixture
def connection(tmp_path):
    connection = load(tmp_path, host_only())
    report.build(connection)
    return connection


def rows(connection, query):
    return connection.execute(query).fetchall()


def test_every_call_the_host_made_is_a_call(connection):
    got = rows(connection, "SELECT session_id, tool, entry, failed, time_precise FROM calls ORDER BY session_id, seq")
    assert got == [
        ("session-a", "evaluate", "host", True, True),
        ("session-a", "evaluate", "host", False, True),
        ("session-a", "shell", "host", True, True),
        ("session-a", "read_file", "host", False, True),
        ("session-a/helper", "class_get", "host", False, True),
    ]


def test_the_hosts_error_type_is_a_kind_when_it_names_one(connection):
    assert rows(connection, "SELECT tool, error_type, error_kind, status_message FROM calls WHERE failed ORDER BY seq") == [
        ("evaluate", "exception", "exception", "Evaluation failed during execution (ZeroDivide)"),
        ("shell", "timeout", None, "timeout"),
    ]


def test_the_arguments_are_the_names_of_the_content(connection):
    assert rows(connection, "SELECT tool, arguments FROM calls WHERE session_id = 'session-a' ORDER BY seq") == [
        ("evaluate", ["code"]), ("evaluate", ["code"]), ("shell", ["command"]), ("read_file", ["path"])]


def test_the_turn_gives_the_model_the_agent_and_the_tokens(connection):
    assert rows(connection, "SELECT DISTINCT session_id, model, agent_name FROM calls ORDER BY 1") == [
        ("session-a", "model-y", "main"), ("session-a/helper", "model-y", "helper")]
    assert rows(connection, "SELECT session_id, input_tokens, output_tokens FROM session_tokens ORDER BY 1") == [
        ("session-a", 500, 20), ("session-a/helper", 500, 20)]


def test_after_a_failure_the_same_tool_with_other_arguments(connection):
    assert rows(connection, "SELECT tool, next_action FROM recoveries WHERE facet = 'all' ORDER BY step") == [
        ("evaluate", "same tool, other arguments"), ("shell", "another tool")]


def test_the_report_and_the_event_log_read_it(connection, tmp_path):
    meta = report.write(connection, tmp_path, max_phases=2)
    assert meta["calls"] == 5 and meta["sessions"] == 2 and meta["hostSpans"] and meta["timePrecise"]
    ocel.build(connection)
    assert rows(connection, "SELECT count(*) FROM ocel_events") == [(5,)]


def test_a_call_both_sides_recorded_is_one_call(tmp_path):
    host = host_request(
        turn("t1", "session-b", 0)
        # Passed its trace context: the image's span is the host span's child.
        + [tool("t1", "a", "mcp__pharo__class_get", 1_000, 300, "t1-root", "session-b"),
           # Passed none: the image's span is in a trace of its own, started while the host waited.
           tool("t1", "b", "mcp__pharo__method_get", 2_000, 300, "t1-root", "session-b"),
           # Recorded by the host alone.
           tool("t1", "c", "shell", 3_000, 100, "t1-root", "session-b")])
    with_context = image_span("t1", "i1", "class_get", T0 + 1_050_000_000, 0.2, "x")
    with_context["parentSpanId"] = "a"
    on_its_own = image_span("other", "i2", "method_get", T0 + 2_050_000_000, 0.2, "x")
    connection = load(tmp_path, [host, image_request([with_context, on_its_own])])
    assert rows(connection, "SELECT tool, entry FROM calls ORDER BY start_time") == [
        ("class_get", "image"), ("method_get", "image"), ("shell", "host")]


def test_a_filters_weeks_never_pair_by_time(tmp_path):
    # With times kept to the week, starting together says nothing: the two stay apart.
    host = host_request([tool("t1", "a", "method_get", 0, 300, None, "session-c")])
    image = image_span("other", "i1", "method_get", T0, 0.2, "x")
    day = datetime.datetime.fromtimestamp(T0 / SECOND, datetime.timezone.utc)
    monday = (day - datetime.timedelta(days=day.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    week = int(monday.timestamp()) * SECOND
    for doc in (host["resourceSpans"][0]["scopeSpans"][0]["spans"][0], image):
        doc["startTimeUnixNano"] = doc["endTimeUnixNano"] = str(week)
    connection = load(tmp_path, [host, image_request([image])])
    assert rows(connection, "SELECT entry FROM calls ORDER BY entry") == [("host",), ("image",)]

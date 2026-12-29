"""저장된 자료(docs/data)가 화면이 기대하는 모양인지 본다. 자료가 아직 없으면 건너뛴다."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from collector import agenda, services, topics
from collector.common import load_json

DOCS = Path(__file__).resolve().parent.parent / "docs"
DATA = DOCS / "data"
need = lambda name: pytest.mark.skipif(not (DATA / name).exists(), reason=f"{name} 없음")  # noqa: E731


@need("agenda.json")
def test_agenda():
    data, detail = load_json(DATA / "agenda.json", {}), load_json(DATA / "agenda-detail.json", [])
    assert [t["id"] for t in data["tasks"]] == [d["id"] for d in detail] == list(range(1, agenda.TASK_COUNT + 1))
    assert all(set(t["topic"]) <= set(topics.KEYS) and t["org"] and t["url"].startswith("https://") for t in data["tasks"])
    assert all(d["aim"] and d["effect"] and len(d["points"]) == len(t["heads"]) for t, d in zip(data["tasks"], detail))
    named = {(g["name"], s["name"]) for g in data["goals"] for s in g["strategies"]}
    assert {(t["goal"], t["strategy"]) for t in data["tasks"]} == named and len(named) == 23
    assert sum(len(d["points"]) for d in detail) == data["points"]
    assert len(data["groups"]) == 10 and all(c["title"] and c["items"] and c["org"] for g in data["groups"] for c in g["cards"])


@need("services.json")
def test_every_service_has_detail_in_its_shard():
    items = load_json(DATA / "services.json", [])
    where = {d["id"]: n for n in range(services.SHARDS) for d in load_json(DATA / "services" / f"{n:02d}.json", [])}
    assert len(items) == len({i["id"] for i in items}) == len(where) >= services.MIN_EXPECTED
    assert all(where[i["id"]] == services.shard_of(i["id"]) for i in items)
    assert all(i["name"] and i["org"] and i["topic"] and set(i["topic"]) <= set(topics.KEYS) for i in items)


@need("meta.json")
def test_press_months_match_meta():
    press = load_json(DATA / "meta.json", {})["sources"].get("press", {})
    files = sorted((f.stem for f in (DATA / "press").glob("20??-??.json")), reverse=True)
    assert press["months"] == files
    seen, major = set(), 0
    for month in files:
        rows = load_json(DATA / "press" / f"{month}.json", [])
        assert rows and all(r["date"].startswith(month) and r["title"] and r["org"] for r in rows)
        assert [r["date"] for r in rows] == sorted((r["date"] for r in rows), reverse=True)
        seen |= {r["id"] for r in rows}
        major += sum("major" in r for r in rows)
    assert len(seen) == press["count"] and len(load_json(DATA / "press" / "major.json", [])) == major


@pytest.mark.skipif(not shutil.which("node"), reason="node 없음")
def test_app_finds_the_same_shard():
    line = next(x for x in (DOCS / "app.js").read_text(encoding="utf-8").splitlines() if x.startswith("const shardOf"))
    ids = ["105100000001", "O00022600024", "SME000000100", "WII00000001", "PTR000050011"]
    out = subprocess.run(["node", "-e", f"const SHARDS={services.SHARDS};{line};console.log({ids!r}.map(shardOf).join())"], capture_output=True, text=True, check=True)
    assert [int(x) for x in out.stdout.split(",")] == [services.shard_of(i) for i in ids]
    assert re.search(rf"SHARDS = {services.SHARDS}\b", (DOCS / "app.js").read_text(encoding="utf-8"))

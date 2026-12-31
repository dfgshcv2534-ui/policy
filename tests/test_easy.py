"""손으로 쓴 쉬운 설명과 낱말 풀이(docs/easy)가 화면이 기대하는 모양인지 본다."""
import json
import re
import shutil
import subprocess
import warnings
from pathlib import Path

import pytest

from collector import easy
from collector.common import load_json

DOCS = Path(__file__).resolve().parent.parent / "docs"
JS = (DOCS / "easy.js").read_text(encoding="utf-8")
WORDS, EASY = (json.loads((DOCS / "easy" / f"{n}.json").read_text(encoding="utf-8")) for n in ("words", "services"))
KINDS = set(re.findall(r"^  (\w+)\(\{[^)]*\}\) \{", JS.split("const kinds = {")[1].split("\n};")[0], re.M))
PARTS = ("who", "what", "when", "how", "eg", "care")
node = pytest.mark.skipif(not shutil.which("node"), reason="node 없음")


def texts(x):
    """안에 든 글을 모두 꺼낸다 (주소는 빼고)"""
    if isinstance(x, str):
        yield x
    elif isinstance(x, dict):
        for k, v in x.items():
            if k not in ("k", "url", "of"):
                yield from texts(v)
    elif isinstance(x, list):
        for v in x:
            yield from texts(v)


def figures(x):
    if isinstance(x, dict):
        if "k" in x:
            yield x
        for v in x.values():
            yield from figures(v)
    elif isinstance(x, list):
        for v in x:
            yield from figures(v)


def test_figures():
    assert KINDS >= {"bars", "parts", "bill", "vs", "year", "steps", "ox", "table"}
    for row in WORDS + EASY:
        for f in figures(row):
            assert f["k"] in KINDS, (row["id"], f["k"])
            if f["k"] in ("bars", "parts"):
                assert all(isinstance(r[1], (int, float)) and r[1] > 0 for r in f["r"]), row["id"]
            if f["k"] == "parts":  # 색이 셋뿐이다
                assert 2 <= len(f["r"]) <= 3, row["id"]
            if f["k"] == "table":
                assert all(len(r) == len(f["h"]) for r in f["r"]), row["id"]


def test_writing():
    """굵게 표시가 짝이 맞고, 긴 줄표가 없고, 문장이 마침표로 끝난다."""
    for row in WORDS + EASY:
        for t in texts(row):
            assert t.count("**") % 2 == 0 and "—" not in t and t == t.strip(), (row["id"], t)
        for part in PARTS:
            for t in row.get(part, []):
                assert not isinstance(t, str) or t.rstrip("*").endswith((".", "?")), (row["id"], part, t)


def test_words():
    ids = {w["id"] for w in WORDS}
    assert len(ids) == len(WORDS) >= 50
    owner = {}
    for w in WORDS:
        assert w["g"] and w["t"] and w["s"] and w["f"] and set(w.get("see", [])) <= ids - {w["id"]}
        assert all(url.startswith("http") for _, url in w.get("src", []))
        re.compile(w.get("no", ""))  # 이 글이 앞뒤에 있으면 다른 뜻으로 보고 밑줄을 긋지 않는다
        for f in w["f"]:
            assert owner.setdefault(re.sub(r"\s", "", f), w["id"]) == w["id"], f"{f}: 두 낱말에 걸려 있다"


def test_services():
    names = {r["id"] for r in load_json(DOCS / "data" / "services.json", [])}
    ids = [e["id"] for e in EASY]
    assert len(ids) == len(set(ids)) >= 40
    for e in EASY:
        assert re.fullmatch(r"20\d\d-\d\d-\d\d", e["on"]) and re.fullmatch(r"[0-9a-f]{8}", e["src"])
        assert e["one"] and all(e[k] for k in ("who", "what", "when", "how")) and len(e["one"]) <= 90
        assert all(url.startswith("http") for _, url in e.get("ref", [])) and e.get("apply", "https://")[:4] in ("http", "")
        if "new" in e:
            assert e["new"]["t"] and e["new"]["p"] and e["new"]["url"].startswith("https://www.korea.kr/")
        if missing := {e["id"], *e.get("see", [])} - names:
            warnings.warn(f"{e['id']}: 정부24에서 사라진 혜택 {missing}")


def test_originals_unchanged():
    """원문이 바뀌면 화면은 쉬운 설명을 접어 두고 원문을 앞에 보여준다. 고장은 아니라서 알리기만 한다."""
    if rows := [e["id"] for e, _ in easy.changed()]:
        warnings.warn(f"원문이 바뀐 혜택 {len(rows)}개: {rows}. python -m collector.easy 로 확인하세요")


@node
def test_app_signs_the_same_way():
    rows = [{"target": "가 나\u00a0다", "content": "1억 2,000만 원\n😀", "due": None}, {}, {"criteria": "\ufeff\u3000ㆍ·"}]
    code = f"global.window={{}};(0,eval)(require('fs').readFileSync({str(DOCS / 'easy.js')!r},'utf8'));console.log({json.dumps(rows)}.map(window.Easy.sign).join())"
    out = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True)
    assert out.stdout.strip().split(",") == [easy.sign(r) for r in rows]


@node
def test_everything_draws():
    code = f"""global.window={{}}; const fs=require('fs'),D={str(DOCS)!r}+'/'; (0,eval)(fs.readFileSync(D+'easy.js','utf8')); const E=window.Easy, bad=[];
    const see=(id,h)=>{{ if(/undefined|NaN|\\[object|\\*\\*/.test(h)||h.length<80) bad.push(id); }};
    for(const w of JSON.parse(fs.readFileSync(D+'easy/words.json'))) see(w.id,E.rich(w.s)+E.mix(w.b)+'<p></p>'.repeat(9));
    for(const e of JSON.parse(fs.readFileSync(D+'easy/services.json'))) see(e.id,E.flow({{}},{{}},{{e}}).html+E.mix(e.eg));
    console.log(JSON.stringify(bad));"""
    out = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True)
    assert json.loads(out.stdout) == []

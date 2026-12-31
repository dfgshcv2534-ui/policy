"""쉬운 설명(docs/easy/services.json)을 쓴 뒤에 정부24 원문이 바뀐 혜택을 찾는다.

    python -m collector.easy              바뀐 혜택과 지금 원문 보기
    python -m collector.easy ID [ID ...]  설명을 다시 맞춰 봤다고 오늘 날짜로 표시하기
"""
from __future__ import annotations

import re
import sys

from . import services
from .build import DATA
from .common import kst_today, load_json

EASY = DATA.parent / "easy" / "services.json"
FIELDS = {"target": "지원 대상", "criteria": "선정 기준", "content": "지원 내용", "due": "신청 기한"}
_SPACE = re.compile("[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+")  # 자바스크립트의 \s와 같은 글자들


def sign(detail: dict) -> str:
    """원문이 바뀌었는지 견주는 값. 화면(easy.js)의 sign과 같은 셈이다. 빈칸만 달라진 것은 같은 글로 본다."""
    h = 2166136261
    for ch in _SPACE.sub("", "|".join(str(detail.get(k) or "") for k in FIELDS)):
        h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return f"{h:08x}"


def original(service_id: str) -> dict | None:
    rows = load_json(DATA / "services" / f"{services.shard_of(service_id):02d}.json", [])
    return next((d for d in rows if d["id"] == service_id), None)


def changed() -> list[tuple[dict, dict | None]]:
    """(쉬운 설명, 지금 원문) 가운데 원문이 바뀐 것. 정부24에서 사라졌으면 원문이 None이다."""
    pairs = [(e, original(e["id"])) for e in load_json(EASY, [])]
    return [(e, d) for e, d in pairs if d is None or sign(d) != e["src"]]


def accept(ids: list[str]) -> None:
    text = EASY.read_text(encoding="utf-8")
    for service_id in ids:
        detail = original(service_id)
        if not detail:
            sys.exit(f"{service_id}: 원문이 없습니다")
        text, n = re.subn(rf'("id": "{re.escape(service_id)}", "src": ")\w+(", "on": ")[\d-]+', rf"\g<1>{sign(detail)}\g<2>{kst_today()}", text)
        if n != 1:
            sys.exit(f"{service_id}: 쉬운 설명이 없습니다")
    EASY.write_text(text, encoding="utf-8")


def main(ids: list[str]) -> None:
    if ids:
        return accept(ids)
    rows = changed()
    print(f"원문이 바뀐 혜택 {len(rows)}개")
    for e, d in rows:
        print(f"\n== {e['id']} ({e['on']}에 씀) {e['one']}")
        print("\n".join(f"[{name}]\n{d.get(k) or '-'}" for k, name in FIELDS.items()) if d else "정부24에서 사라졌습니다")


if __name__ == "__main__":
    main(sys.argv[1:])

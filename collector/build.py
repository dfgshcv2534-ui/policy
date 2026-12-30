"""모든 출처를 모아 docs/data 를 갱신한다.

- 한 출처가 실패하면 그 출처의 지난 데이터를 그대로 두고, 나머지는 갱신한다.
- 보도자료는 달마다 파일을 나눠 쌓고, 실행할 때마다 조금씩 과거로 거슬러 채운다.
"""
from __future__ import annotations

import argparse
import logging
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

from . import agenda, press, services
from .common import SourceError, api_key, kst_now, kst_today, load_json, log, make_session, redact, write_json, write_rows
from .topics import KEYS, LABEL

DATA = Path(__file__).resolve().parent.parent / "docs" / "data"
PRESS_START = date(2025, 6, 4)  # 이재명 정부 출범일. 여기까지 거슬러 올라가며 채운다
FIRST_DAYS = 30                 # 처음 실행할 때 받는 기간
OVERLAP_DAYS = 4                # 늦게 올라오거나 고친 글을 잡으려고 매번 다시 읽는 기간
RECENT_DAYS = 30                # meta.json에 적는 분야별 '최근 발표' 수


# ---------------------------------------------------------------- 보도자료
def load_press(root: Path) -> dict[str, dict]:
    items = {}
    for f in sorted((root / "press").glob("20??-??.json")):
        for row in load_json(f, []):
            items[row["id"]] = row
    return items


def save_press(root: Path, items: dict[str, dict]) -> tuple[list[str], int]:
    """달별 파일과 대책·법령 모음을 쓴다. (달 목록, 묶은 뒤 건수)"""
    rows = press.merge_joint(list(items.values()))
    months: dict[str, list] = {}
    for row in rows:
        months.setdefault(row["date"][:7], []).append(row)
    newest_first = {"key": lambda x: (x["date"], int(x["id"])), "reverse": True}
    for month, part in months.items():
        write_rows(root / "press" / f"{month}.json", sorted(part, **newest_first))
    write_rows(root / "press" / "major.json", sorted((r for r in rows if r.get("major")), **newest_first))
    return sorted(months, reverse=True), len(rows)


def update_press(session, root: Path, old: dict, *, backfill_days: int) -> dict:
    today = kst_today()
    items = load_press(root)
    have_from = date.fromisoformat(old["from"]) if items and old.get("from") else None
    have_to = date.fromisoformat(old["to"]) if items and old.get("to") else None
    since = have_to - timedelta(days=OVERLAP_DAYS) if have_to else today - timedelta(days=FIRST_DAYS)
    items.update({r["id"]: r for r in press.collect(session, since, today)})
    covered = min(have_from, since) if have_from else since
    months, count = save_press(root, items)
    if backfill_days and covered > PRESS_START:
        until = covered - timedelta(days=1)
        start = max(PRESS_START, until - timedelta(days=backfill_days - 1))
        try:
            items.update({r["id"]: r for r in press.collect(session, start, until)})
            covered = start
            months, count = save_press(root, items)
        except SourceError as e:  # 과거 채우기는 실패해도 다음 실행에서 이어 간다
            log.warning("과거 보도자료 채우기 실패: %s", e)
    return {"count": count, "from": covered.isoformat(), "to": today.isoformat(), "months": months}


# ---------------------------------------------------------------- 혜택
def update_services(session, root: Path, old: dict) -> dict:
    items, details = services.collect(session, api_key())
    before = old.get("count") or 0
    if before and len(items) < before * 0.8:
        raise SourceError(f"혜택이 {before}건에서 {len(items)}건으로 크게 줄어 저장하지 않음")
    save_services(root, items, details)
    return {"count": len(items), "via": "행정안전부 공공서비스 정보"}


def save_services(root: Path, items: list[dict], details: list[dict]) -> None:
    write_rows(root / "services.json", items)
    shards: dict[int, list] = {n: [] for n in range(services.SHARDS)}
    for d in details:
        shards[services.shard_of(d["id"])].append(d)
    for n, rows in shards.items():
        write_rows(root / "services" / f"{n:02d}.json", rows)


# ---------------------------------------------------------------- 국정과제
def update_agenda(session, root: Path, old: dict) -> dict:
    data, detail = agenda.collect(session)
    save_agenda(root, data, detail)
    return {"count": len(data["tasks"])}


def save_agenda(root: Path, data: dict, detail: list[dict]) -> None:
    write_json(root / "agenda.json", data)
    write_rows(root / "agenda-detail.json", detail)


# ---------------------------------------------------------------- 요약
def topic_counts(root: Path) -> dict[str, dict[str, int]]:
    """분야 × 층(국정과제·최근 발표·혜택) 건수. 한 건이 두 분야에 걸리면 양쪽에 센다."""
    recent = (kst_today() - timedelta(days=RECENT_DAYS)).isoformat()
    layers = {
        "agenda": load_json(root / "agenda.json", {}).get("tasks", []),
        "press": [r for r in load_press(root).values() if r["date"] >= recent],
        "services": load_json(root / "services.json", []),
    }
    counted = {name: Counter(t for row in rows for t in row.get("topic", [])) for name, rows in layers.items()}
    return {k: {name: c[k] for name, c in counted.items()} for k in KEYS}


def build(root: Path = DATA, *, only: set[str] | None = None, backfill_days: int = 30, session=None) -> dict:
    session = session or make_session()
    meta = load_json(root / "meta.json", {})
    status, tried = meta.get("sources", {}), []
    jobs = {
        "agenda": lambda old: update_agenda(session, root, old),
        "press": lambda old: update_press(session, root, old, backfill_days=backfill_days),
        "services": lambda old: update_services(session, root, old),
    }

    def run(name: str) -> None:
        old = {k: v for k, v in status.get(name, {}).items() if k != "error"}
        try:
            status[name] = {**jobs[name](old), "ok": True, "at": kst_now().isoformat(timespec="minutes")}
            log.info("%s 갱신: %d건", name, status[name]["count"])
        except Exception as e:  # noqa: BLE001  한 출처의 문제로 전체를 멈추지 않는다
            log.warning("%s 실패, 지난 데이터 유지: %s", name, redact(e))
            status[name] = {**old, "ok": False, "error": redact(e)[:200]}

    for name in jobs:
        if only and name not in only:
            continue
        if name == "services" and not api_key():
            log.info("DATA_GO_KR_KEY 가 없어 혜택은 지난 자료를 그대로 둔다")
            continue
        tried.append(name)
        run(name)
    for name in [n for n in tried if not status[n]["ok"]]:  # 잠깐 접속이 안 됐을 수 있어 맨 끝에 한 번 더
        log.info("%s 다시 시도", name)
        run(name)
    write_meta(root, status)
    return {"tried": tried, "sources": status}


def write_meta(root: Path, status: dict) -> None:
    write_json(root / "meta.json", {
        "updated": kst_now().isoformat(timespec="minutes"),
        "recentDays": RECENT_DAYS,
        "topics": [{"key": k, "label": LABEL[k]} for k in KEYS],
        "sources": status,
        "counts": topic_counts(root),
    })


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="정부 정책 수집")
    p.add_argument("--only", nargs="*", choices=["agenda", "press", "services"], help="일부 출처만 갱신")
    p.add_argument("--backfill-days", type=int, default=30, help="이번 실행에서 과거로 더 채울 날 수 (0이면 안 채움)")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    logging.getLogger("urllib3").setLevel(logging.ERROR)
    done = build(only=set(args.only) if args.only else None, backfill_days=args.backfill_days)
    bad = [n for n in done["tried"] if not done["sources"][n].get("ok")]
    if bad:
        log.warning("갱신하지 못한 출처: %s", ", ".join(bad))
    # 하나도 성공하지 못했을 때만 실패로 끝낸다
    return 1 if bad and len(bad) == len(done["tried"]) else 0


if __name__ == "__main__":
    sys.exit(main())

"""정책 발표: 정책브리핑(korea.kr) 부처 보도자료 목록.

정책브리핑 RSS 는 2026-07-01 에 끝나서 공개 목록 페이지를 읽는다.
제목·부처·날짜·요약과 원문 링크만 남기고 본문은 저장하지 않는다.
"""
from __future__ import annotations

import re
import time
from datetime import date

from bs4 import BeautifulSoup

from .common import SourceError, clean, get, log, shorten, to_iso
from .topics import classify, major_kind

LIST_URL = "https://www.korea.kr/briefing/pressReleaseList.do"
VIEW_URL = "https://www.korea.kr/briefing/pressReleaseView.do?newsId="
PAUSE = 0.7      # 쪽 사이에 쉬는 시간(초)
MAX_PAGES = 400
BODY_KEEP = 1200  # 분야를 나눌 때 보는 본문 길이. 저장하지는 않는다


def parse_list(page_html: str) -> list[dict]:
    """목록 한 쪽 → [{id, title, sum, org, date}]"""
    soup = BeautifulSoup(page_html, "html.parser")
    out, seen = [], set()
    for a in soup.select("a[href*='pressReleaseView.do']"):
        m = re.search(r"newsId=(\d+)", a.get("href", ""))
        title_el = a.select_one("strong")
        meta = [clean(s.get_text(" ")) for s in a.select("span.source span")]
        day = next((to_iso(t) for t in meta if to_iso(t)), None)
        org = next((t for t in meta if t and not to_iso(t)), "")
        if not m or not title_el or not day or m.group(1) in seen:
            continue
        seen.add(m.group(1))
        title = clean(title_el.get_text(" "))
        lead_el = a.select_one("span.lead")
        lead = clean(lead_el.get_text(" ")) if lead_el else ""  # 요약 칸에 본문 앞부분이 통째로 들어 있다
        out.append({"id": m.group(1), "title": title, "body": lead[:BODY_KEEP], "org": org, "date": day})
    return out


_TAG = re.compile(
    r"^\s*[\[(（<【]\s*(보도\s?자료|보도\s?참고(\s?자료)?|참고(자료)?|(정부|관계부처|부처)\s?합동|(정부\s?)?공동(\s?보도)?|국영문\s?동시배포|즉시보도|배포즉시"
    r"|\d[\d.,/\s월화수목금토일()]*\s?(조간|석간|보도자료|보도참고(자료)?|(행사|브리핑)\s?(시작|종료)\s?(\(\d+시\))?|\S{0,8}종료\s?후))\s*[\])）>】]\s*")


def clean_title(title: str) -> str:
    """'[보도자료]', '[5.11.월.조간]'처럼 배포용으로 붙은 꼬리표를 뗀다. '설명자료'·'동정'은 뜻이 있어 남긴다."""
    bare = title
    while _TAG.match(bare):
        bare = _TAG.sub("", bare, count=1)
    return bare or title


_BULLET = "□❑◻▢▷◇◆■▪✓○◦ㅇ"
_AREAS = "서울|부산|대구|인천|광주|대전|울산|세종|경기남부|경기북부|강원|충북|충남|전북|전남|경북|경남|제주|수도권"
_FILLER = re.compile(
    r"관련 (보도자료 )?내용입니다\.?|[※*]*\s*(보다 )?(자세한|상세한?|세부)\s?(사항|내용)(은|을|:|\s(?=첨부)).{0,160}?(바랍니다|주세요|주십시오|부탁드립니다|(참조|참고|확인)(?!\s?[하해]))\.?"
    r"|※ 대용량 첨부파일은.{0,200}?(바랍니다|주세요)\.?|\[?※ 상세내용 첨부파일 참조\]?"
    r"|[※*<\[(]*\s?(문\s?의(처)?|담당(자|부서)?)\s*[.:：].*$"
)
_NAMES = r"장관|청장|처장|위원장|본부장|실장|원장|총장|차장|이사장|사장|장관직무대행|권한대행"


def _body_start(text: str, org: str) -> int:
    """부제를 건너뛰고 본문 첫 문장이 시작하는 자리."""
    head = re.search(r"[□❑◻▢]", text[:400])  # 부제를 늘어놓고 □ 부터 본문이 시작하는 글이 많다
    if head and len(text) - head.end() > 30:
        return head.end()
    if org:  # '서부지방산림청은 …', '보건복지부는 …'
        name = re.escape(org)
        m = re.search(rf"(?:[가-힣]{{2,5}}지방|{_AREAS})?{name}(?=[은는]\s)", text[:350])
        if m:
            return m.start()
    # 줄표·글머리표로 나눴을 때 '…다.'로 끝나는 문장이 처음 나오는 조각
    pos = 0
    for part in re.split(rf"(\s-+\s?|-{{2,}}\s?|(?<=[가-힣)”\"'’」])-\s|[{_BULLET}])", text[:600]):
        if len(part) > 25 and re.search(r"[가-힣]다\s?\.", part):
            return pos
        pos += len(part)
    return 0


def summarize(title: str, body: str, org: str = "") -> str:
    """본문 앞부분에서 되풀이되는 제목·부제와 '(장관 ○○○)' 같은 군더더기를 덜어 낸 한두 줄."""
    text = _FILLER.sub("", body).strip()
    text = re.sub(rf"\s*[(（](?:{_NAMES})[^)）]{{0,60}}[)）]", "", text)
    text = re.sub(r"\s*[(（]이하\s*[^)）]{1,30}[)）]", "", text)
    text = text[_body_start(text, org):]
    bare = re.sub(r"\W", "", title)
    if bare and re.sub(r"\W", "", text).startswith(bare):  # 제목이 그대로 다시 나오면 건너뛴다
        n = 0
        for i, ch in enumerate(text):
            n += bool(re.match(r"\w", ch))
            if n >= len(bare):
                text = text[i + 1:]
                break
    text = re.sub(rf"\s*[{_BULLET}]\s*|\s-{{1,2}}\s|-{{2,}}", " ", text)
    text = re.sub(r"(?<=[가-힣]다\.)(?=[^\s\d.)])", " ", text)
    text = re.sub(r"^(관련\s?)?입니다\.?\s*", "", clean(text).lstrip(" -–—·ㆍ:,.*'\"”’」』)]>▶√▣❍•※!")).strip()
    same = re.sub(r"\W", "", text)
    return "" if len(text) < 15 or same in bare or bare == same else shorten(text, 150)


def finish(row: dict) -> dict:
    item = {"id": row["id"], "date": row["date"], "org": row["org"], "title": clean_title(row["title"])}
    short = summarize(row["title"], row["body"], row["org"])
    if short:
        item["sum"] = short
    item["topic"] = classify(row["title"], row["body"], row["org"])
    kind = major_kind(row["title"])
    if kind:
        item["major"] = kind
    return item


def merge_joint(rows: list[dict]) -> list[dict]:
    """여러 부처가 같은 날 같은 제목으로 낸 합동 발표를 하나로 묶고, 함께 낸 부처를 with 에 적는다."""
    groups: dict[tuple[str, str], list[dict]] = {}
    for r in rows:
        groups.setdefault((r["date"], re.sub(r"\W", "", r["title"]) or r["id"]), []).append(r)
    out = []
    for same in groups.values():
        same.sort(key=lambda r: int(r["id"]))
        first = same[0]
        orgs = [o for r in same for o in [r["org"], *r.get("with", [])]]
        others = [o for o in dict.fromkeys(orgs) if o != first["org"]]
        out.append({**first, "with": others} if others else first)
    return out


def collect(session, since: date, until: date) -> list[dict]:
    """since~until 사이 보도자료를 최신순으로 넘기며 모은다."""
    items: dict[str, dict] = {}
    for page in range(1, MAX_PAGES + 1):
        resp = get(session, LIST_URL, params={"pageIndex": page, "startDate": since.isoformat(), "endDate": until.isoformat()})
        if resp.status_code != 200:
            raise SourceError(f"보도자료 목록 HTTP {resp.status_code}")
        rows = parse_list(resp.text)
        if page == 1 and not rows:
            raise SourceError("보도자료 목록에서 글을 찾지 못함 (화면 구조가 바뀌었을 수 있음)")
        fresh = [r for r in rows if r["id"] not in items]
        for r in fresh:
            if since.isoformat() <= r["date"] <= until.isoformat():
                items[r["id"]] = finish(r)
        if not fresh or min(r["date"] for r in rows) < since.isoformat():
            break
        time.sleep(PAUSE)
    log.info("보도자료 %s~%s: %d건", since, until, len(items))
    return sorted(items.values(), key=lambda x: (x["date"], x["id"]), reverse=True)

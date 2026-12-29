"""국정과제: 정책브리핑 '이재명정부 123대 국정과제'(korea.kr/govVision).

- 목록(번호·이름·주관 부처)은 소개 페이지에서, 과제목표·주요내용·기대효과와 '정책대상별 국정과제'는
  공식 PDF에서 읽는다.
- 두 곳의 번호와 이름이 서로 맞는지, 비어 있는 칸이 없는지 확인하고, 하나라도 어긋나면 저장하지 않는다.
- 거의 바뀌지 않으므로 매일 돌리지 않는다: python -m collector --only agenda
"""
from __future__ import annotations

import re
from difflib import SequenceMatcher

from bs4 import BeautifulSoup

from .common import SourceError, clean, get, log

PAGE_URL = "https://www.korea.kr/govVision/"
PDF_URL = "https://www.korea.kr/common/download.do?fileId=145737019"
TASK_COUNT = 123

ORG_FULL = {
    "국조실": "국무조정실", "행안부": "행정안전부", "방미통위": "방송미디어통신위원회", "인권위": "국가인권위원회",
    "보훈부": "국가보훈부", "인사처": "인사혁신처", "권익위": "국민권익위원회", "기획처": "기획예산처", "재경부": "재정경제부",
    "과기정통부": "과학기술정보통신부", "개인정보위": "개인정보보호위원회", "산업부": "산업통상부", "국토부": "국토교통부",
    "복지부": "보건복지부", "중기부": "중소벤처기업부", "기후부": "기후에너지환경부", "금융위": "금융위원회",
    "행복청": "행정중심복합도시건설청", "해수부": "해양수산부", "공정위": "공정거래위원회", "농식품부": "농림축산식품부",
    "노동부": "고용노동부", "성평등부": "성평등가족부", "문체부": "문화체육관광부", "방사청": "방위사업청", "동포청": "재외동포청",
    "질병청": "질병관리청",
}

# 과제별 분야. 123개뿐이라 이름을 보고 직접 나눴다. 앞이 대표 분야.
_TOPIC_NOS: dict[str, str] = {
    "housing": "62 63 / 49 50",
    "jobs": "75 92 93 94 95 96",
    "welfare": "77 78 79 87 88 89 90 91 97 98 / 59 63 82 85 95",
    "health": "32 83 84 85 86",
    "education": "55 99 100 101 102",
    "economy": "17 18 33 46 47 48 58 59 60 64 65 66 82 / 53",
    "business": "29 30 34 35 36 37 61 67 81 / 19 33 41 51 113",
    "tech": "20 21 22 23 24 25 26 27 28 / 29 31 32 99 108",
    "climate": "38 39 40 41 42 43 44 45 / 15",
    "agri": "56 68 69 70 71 76 80",
    "safety": "31 57 72 73 74 / 4 75 76 98",
    "culture": "7 103 104 105 106 107 108",
    "security": "2 11 12 109 110 111 112 113 114 115 116 117 118 119 120 121 122 123",
    "admin": "1 3 4 5 6 8 9 10 13 14 15 16 19 49 50 51 52 53 54 / 18 24 36 74",
}


def task_topics() -> dict[int, list[str]]:
    first: dict[int, list[str]] = {}
    second: dict[int, list[str]] = {}
    for key, text in _TOPIC_NOS.items():
        main, _, extra = text.partition("/")
        for n in main.split():
            first.setdefault(int(n), []).append(key)
        for n in extra.split():
            second.setdefault(int(n), []).append(key)
    return {n: keys + second.get(n, []) for n, keys in sorted(first.items())}


def orgs(text: str) -> list[str]:
    names = [n.strip() for n in re.split(r"[·,ㆍ・]", re.sub(r"\s*등$", "", text.strip("() "))) if n.strip()]
    return [ORG_FULL.get(n, n) for n in names]


def parse_page(page_html: str) -> dict:
    """소개 페이지 → 목표·전략·과제 목록."""
    soup = BeautifulSoup(page_html, "html.parser")
    goals, tasks = [], []
    for wrap in soup.select(".accordion-item-wrap"):
        goal = {"no": len(goals) + 1, "name": "", "strategies": []}
        goals.append(goal)
        for box in wrap.select(".accordion-item"):
            items = box.select("ol.number-list > li")
            label = clean(" ".join(t for t in box.find_all(string=True) if not t.find_parent("ol")))
            strategy = clean(re.sub(r"^전략\s*\d+", "", label))
            goal["strategies"].append({"name": strategy})
            for li in items:
                spans = [clean(s.get_text(" ")) for s in li.find_all("span")]
                org = next((s for s in reversed(spans) if re.fullmatch(r"\(.*\)", s)), "")
                title = clean(li.find("a").get_text(" "))
                href = li.find("a").get("href", "")
                no = int(li.get("value") or 0) or int(re.search(r"govVision_(\d+)\.pdf", href).group(1))
                tasks.append({"id": no, "no": no, "title": title, "org": orgs(org), "goal": goal["no"], "strategy": strategy, "url": href})
    return {"goals": goals, "tasks": tasks}


# ---------------------------------------------------------------- PDF
_INVISIBLE = "\x07\x08"      # 글머리표 뒤에 숨어 있는 탭·백스페이스 문자
_SECTIONS = {"과제목표": "aim", "주요내용": "points", "기대효과": "effect"}


def _lines(page) -> list[dict]:
    out = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            spans = [s for s in line["spans"] if s["text"].strip(f" {_INVISIBLE}\u2002\u2003")]
            if spans and line["bbox"][1] > 40:  # 쪽 번호·머리말은 뺀다
                raw = "".join(s["text"] for s in line["spans"]).translate({ord(c): None for c in _INVISIBLE})
                out.append({"y": round(line["bbox"][1]), "x": line["bbox"][0], "spans": spans, "raw": raw})
    out.sort(key=lambda r: (r["y"], r["x"]))
    return out


def _join(a: str, b: str) -> str:
    """줄이 바뀐 글을 잇는다. 원문이 빈칸에서 줄을 바꿨을 때만 띄운다."""
    if not a or a.endswith(" "):
        return a + b
    return a + " " + b if re.match(r"[「(‘“▲*※-]", b) else a + b


def _split_head(line: dict) -> tuple[str, str]:
    """'소제목  설명' 한 줄을 나눈다. 소제목은 굵은 글씨이거나 넓은 빈칸(전각)으로 떨어져 있다."""
    bold = "".join(s["text"] for s in line["spans"] if "SemiBold" in s["font"])
    if clean(re.sub(rf"[{_INVISIBLE}•]", "", bold)):
        rest = "".join(s["text"] for s in line["spans"] if "SemiBold" not in s["font"])
    elif "\u2003" in line["raw"]:
        bold, _, rest = line["raw"].partition("\u2003")
    else:
        bold, rest = "", line["raw"]
    drop = {ord(c): None for c in _INVISIBLE}
    return clean(bold.translate(drop).lstrip(" •")), rest.translate(drop).replace("\u2003", " ").lstrip(" •")


def read_task_page(page, task: dict | None) -> dict | None:
    """과제 한 쪽을 읽는다. 과제 이름이 없는 쪽은 앞 과제가 이어진 것이므로 task 에 이어 붙인다."""
    lines = _lines(page)
    section = task["_section"] if task else ""
    if "◉ 과제목표" in page.get_text():
        task, section = {"no": 0, "title": "", "aim": [], "points": [], "effect": []}, ""
    if task is None:
        return None
    for line in lines:
        text = line["raw"].replace("\u2002", " ").replace("\u2003", " ")
        flat = clean(text)
        if flat.startswith("◉"):
            section = _SECTIONS.get(flat[1:].strip(), "")
            continue
        if not section:
            m = re.match(r"(\d{1,3})\s+(.+)", flat)
            if m and not task["no"]:
                task["no"], task["title"] = int(m.group(1)), m.group(2)
            elif task["no"] and any("SemiBold" in s["font"] for s in line["spans"]):
                task["title"] += " " + flat  # 두 줄짜리 이름
            continue
        bullet = flat.startswith("•")
        if section in ("aim", "effect"):
            if bullet or re.match(r"[*※] ?", flat):  # '* 설명'은 딸린 줄로 따로 둔다
                task[section].append(text.lstrip(" •"))
            elif task[section]:
                task[section][-1] = _join(task[section][-1], text)
            continue
        if bullet:
            head, body = _split_head(line)
            task["points"].append({"h": head, "t": body, "s": []})
            continue
        if not task["points"]:
            continue
        point = task["points"][-1]
        if re.match(r"[-*※▲]", flat):
            point["s"].append(text.lstrip())
        elif point["s"]:
            point["s"][-1] = _join(point["s"][-1], text)
        else:
            point["t"] = _join(point["t"], text)
    task["_section"] = section
    return task


def _notes(lines: list[str]) -> list[str]:
    """원문에서 '… 확대* (중국) …'처럼 붙어 버린 딸린 줄을 나눈다."""
    return [clean(x) for line in lines for x in re.sub(r"(?<=[가-힣)])\* (?=\()", "\n* ", line).split("\n")]


def _tidy(task: dict) -> dict:
    return {
        "no": task["no"], "title": clean(task["title"]),
        "aim": [clean(t) for t in task["aim"]],
        "points": [{"h": p["h"], "t": clean(p["t"]), "s": _notes(p["s"])} for p in task["points"]],
        "effect": [clean(t) for t in task["effect"]],
    }


def read_group_page(page, group: str) -> tuple[list[dict], str]:
    """'정책대상별 국정과제' 한 쪽(두 단 카드). 대상 이름은 왼쪽 단에 있고, 그 줄부터 다음 이름까지 이어진다."""
    lines = _lines(page)
    middle = page.rect.width / 2

    def style(line, font, low, high):
        s = line["spans"][0]
        return font in s["font"] and low <= s["size"] <= high

    labels = [(line["y"], clean(line["raw"]).replace("‧", "·")) for line in lines if style(line, "-Bold", 11.6, 12.5) and line["x"] < middle]
    cards = []
    for side in (0, 1):
        column = [r for r in lines if (r["x"] >= middle - 12) == bool(side)]
        card = None
        for line in column:
            flat = clean(line["raw"])
            if style(line, "SemiBold", 7.0, 7.6):
                name = next((n for y, n in reversed(labels) if line["y"] >= y - 8), group)
                card = {"y": line["y"], "side": side, "group": name, "title": "", "org": orgs(flat), "items": []}
                cards.append(card)
            elif card is None or style(line, "-Bold", 11, 13):
                continue
            elif style(line, "SemiBold", 8.5, 9.3):
                card["title"] = clean(card["title"] + " " + flat)
            elif flat.startswith("•"):
                card["items"].append(line["raw"].lstrip(" •"))
            elif card["items"] and line["spans"][0]["size"] > 5:
                card["items"][-1] = _join(card["items"][-1], line["raw"])
    cards.sort(key=lambda c: (round(c["y"] / 12), c["side"]))
    return cards, (labels[-1][1] if labels else group)


def parse_pdf(data: bytes) -> tuple[dict[int, dict], list[dict]]:
    """PDF → (번호별 과제 내용, 대상별 묶음)."""
    import pymupdf  # 국정과제를 새로 읽을 때만 필요하다

    tasks: dict[int, dict] = {}
    groups: list[dict] = []
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        texts = [p.get_text() for p in doc]
        # 대상별: '2. 정책대상별 국정과제' 쪽부터 카드가 있는 쪽까지
        first = next((i for i, t in enumerate(texts) if "정책대상별 국정과제" in t and "• " in t), None)
        name = ""
        for i in range(first or 0, len(texts) if first is not None else 0):
            cards, name = read_group_page(doc[i], name)
            if not cards:
                break
            for c in cards:
                if not groups or groups[-1]["name"] != c["group"]:
                    groups.append({"name": c["group"], "cards": []})
                groups[-1]["cards"].append({"title": c["title"], "org": c["org"], "items": [clean(x) for x in c["items"]]})
        # 과제별: 전략 이름만 있는 쪽에서는 이어 읽기를 끊는다
        task = None
        for i, text in enumerate(texts):
            if "◉" not in text:
                task = None
                continue
            task = read_task_page(doc[i], task)
            if task:
                tasks[task["no"]] = task
    return {n: _tidy(t) for n, t in sorted(tasks.items())}, groups


def same_title(a: str, b: str) -> bool:
    """소개 페이지와 PDF 의 표기가 조금 다른 과제가 있다('경제성장의 대동맥' / '경제성장 대동맥')."""
    flat = [re.sub(r"[^0-9A-Za-z가-힣]", "", x) for x in (a, b)]
    return bool(flat[0] and flat[1]) and SequenceMatcher(None, *flat).ratio() >= 0.9


GOAL_NAMES = ["국민이 하나되는 정치", "세계를 이끄는 혁신경제", "모두가 잘사는 균형성장", "기본이 튼튼한 사회", "국익 중심의 외교안보"]


def combine(listing: dict, details: dict[int, dict], groups: list[dict]) -> tuple[dict, list[dict]]:
    """목록과 PDF 를 맞춰 보고 (목록용, 상세용)으로 나눈다."""
    tasks = listing["tasks"]
    if [t["no"] for t in tasks] != list(range(1, TASK_COUNT + 1)) or len(listing["goals"]) != len(GOAL_NAMES):
        raise SourceError(f"국정과제 목록이 {len(tasks)}개로 읽힘 (화면 구조가 바뀌었을 수 있음)")
    wrong = [t["no"] for t in tasks if t["no"] not in details or not same_title(t["title"], details[t["no"]]["title"])]
    if wrong:
        raise SourceError(f"국정과제 목록과 PDF 가 어긋남: {wrong[:8]}")
    empty = [n for n, d in details.items() if not (d["aim"] and d["points"] and d["effect"])]
    if empty or not groups or any(not c["title"] or not c["items"] for g in groups for c in g["cards"]):
        raise SourceError(f"국정과제 내용이 빈 채로 읽힘: {empty[:8] or '대상별 묶음'}")
    topics = task_topics()
    for goal, name in zip(listing["goals"], GOAL_NAMES):
        goal["name"] = name
    for t in tasks:
        t["goal"] = GOAL_NAMES[t["goal"] - 1]
        t["topic"] = topics[t["no"]]
        t["heads"] = [p["h"] or p["t"][:30] for p in details[t["no"]]["points"]]
    detail = [{"id": n, **{k: details[n][k] for k in ("aim", "points", "effect")}} for n in range(1, TASK_COUNT + 1)]
    data = {
        "about": "이재명 정부가 2025년 9월 16일 국무회의에서 확정한 과제예요.",
        "url": PAGE_URL, "pdf": PDF_URL,
        "points": sum(len(d["points"]) for d in detail),
        "goals": listing["goals"], "tasks": tasks, "groups": groups,
    }
    return data, detail


def collect(session) -> tuple[dict, list[dict]]:
    page, pdf = get(session, PAGE_URL, attempts=5), get(session, PDF_URL, attempts=5, timeout=120)
    if page.status_code != 200 or not pdf.content.startswith(b"%PDF"):
        raise SourceError("국정과제 페이지나 PDF 를 받지 못함")
    page.encoding = "utf-8"
    data, detail = combine(parse_page(page.text), *parse_pdf(pdf.content))
    log.info("국정과제 %d개, 주요내용 %d개, 대상별 묶음 %d개", len(data["tasks"]), data["points"], len(data["groups"]))
    return data, detail

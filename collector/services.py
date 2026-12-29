"""혜택·지원 제도: 행정안전부 '대한민국 공공서비스(혜택) 정보' API (공공데이터포털 15113968).

목록(serviceList)·상세(serviceDetail)·지원조건(supportConditions)을 받아 두 갈래로 나눈다.
- 목록용 한 줄: 검색·필터에 쓰는 짧은 정보
- 상세: 지원대상·선정기준·지원내용처럼 긴 글. 눌렀을 때만 받는다.
"""
from __future__ import annotations

import re
import time

from .common import SourceError, clean, clean_block, get, log, redact, shorten, to_int, to_iso
from .topics import classify

BASE = "https://api.odcloud.kr/api/gov24/v3"
PER_PAGE = 1000
MIN_EXPECTED = 5000  # 이보다 적으면 응답이 잘린 것으로 보고 저장하지 않는다
SHARDS = 64

SIDO = {
    "서울특별시": "서울", "부산광역시": "부산", "대구광역시": "대구", "인천광역시": "인천", "대전광역시": "대전",
    "울산광역시": "울산", "세종특별자치시": "세종", "경기도": "경기", "강원특별자치도": "강원", "강원도": "강원",
    "충청북도": "충북", "충청남도": "충남", "전북특별자치도": "전북", "전라북도": "전북", "경상북도": "경북", "경상남도": "경남",
    "제주특별자치도": "제주",
    # 2026년에 합쳐진 곳. 예전 이름으로 온 자료도 같은 곳으로 모은다
    "전남광주통합특별시": "전남광주", "광주광역시": "전남광주", "전라남도": "전남광주",
}
_SHORT = {**{v: v for v in SIDO.values()}, "전남": "전남광주"}
LOCAL_TYPES = ("시군구", "광역시도", "지방공기업", "지방출자_출연기관", "교육청")
# 이름만으로는 지역을 알 수 없거나 헷갈리는 지방 기관
ORG_PLACE = {
    "광주도시관리공사": ("경기", "광주시"), "광주교통공사": ("전남광주", ""), "광주신용보증재단": ("전남광주", ""),
    "광주환경공단": ("전남광주", ""), "남도장학회": ("전남광주", ""), "세종문화회관": ("서울", ""), "벡스코": ("부산", ""),
    "한국전통문화전당": ("전북", "전주시"),
}

# 대상: (이름, 자격 코드, 글에서 찾을 낱말)
AUDIENCE: list[tuple[str, tuple[str, ...], str]] = [
    ("청년", (), r"청년|만\s?(18|19)세\s?(이상|~|∼|-)\s?(만\s?)?(3[0-9]|4[0-5])세"),
    ("임신·출산", ("JA0301", "JA0302", "JA0303"), r"임산부|임신|난임|출산|산모|신생아|산후|출생아|예비부모"),
    ("영유아·아동", ("JA0317",), r"영유아|영아|유아|아동|어린이|보육|초등"),
    ("청소년·학생", ("JA0318", "JA0319", "JA0320"), r"청소년|중학생|고등학생|대학생|학생|학자금|장학"),
    ("어르신", (), r"어르신|노인|경로|고령|독거|기초연금|만?\s?6[05]세\s?이상"),
    ("장애인", ("JA0328",), r"장애인|장애아|장애\s?정도|발달장애"),
    ("저소득", ("소득",), r"기초생활|수급자|차상위|저소득|생계급여|의료급여"),
    ("한부모·조손", ("JA0403",), r"한부모|조손|미혼모|미혼부"),
    ("다문화·북한이탈", ("JA0401", "JA0402"), r"다문화|결혼이민|북한이탈|탈북"),
    ("다자녀", ("JA0411",), r"다자녀|다둥이|(둘째|셋째|넷째)\s?(아|자녀|이상|출산|출생)"),
    ("1인가구", ("JA0404",), r"1인\s?가구|독거|홀로\s?사는"),
    ("무주택", ("JA0412",), r"무주택|전세|월세|임대주택|세입자|임차(인|보증금|가구|급여)|(주택|주거)\S{0,3}\s?임차"),
    ("전입", ("JA0413",), r"전입(?!학)"),
    ("구직자", ("JA0327",), r"구직|실업|미취업|취업\s?준비"),
    ("근로자", ("JA0326",), r"근로자|노동자|재직|직장인"),
    ("소상공인·기업", (), r"소상공인|자영업|중소기업|창업|사업자|점포|전통시장"),
    ("농어업인", ("JA0313", "JA0314", "JA0315", "JA0316"), r"농업인|어업인|농가|어가|임업인|축산농|귀농|귀어|농어민|농어업"),
    ("국가유공자", ("JA0329",), r"국가유공|보훈|참전|독립유공"),
    ("환자", ("JA0330",), r"환자|희귀질환|난치"),
]
_AUD_RX = [(name, codes, re.compile(rx)) for name, codes, rx in AUDIENCE]
# 받는 사람이 아닌데 낱말만 들어 있는 곳. 지우고 나서 본다
_NOT_TARGET = re.compile(
    r"\([^()]*제외[^()]*\)|제외\s?(대상|자)?\s?[:：][^○●■□▶ㅇ◦]*|\S*수급자\S{0,2}\s?제외"  # (타 산업 근로자 및 사업자 제외)
    r"|창업\s?보육|고령군|월출산|연구직|(대|전|순|상|교)환자|전세(버스|계|기)"
    r"|상시\s?(근로자|종업원)|근로자\s?수|근로자\s?(가구|월\s?평균|평균)|재직\s?증명서"  # 규모·소득 기준과 서류 이름
    r"|공공사업자|사업자\s?등록\s?(사실이\s?)?(이\s?)?없"
)
# 묶음마다 '해당사항없음' 코드가 있다. 이것이 켜져 있으면 누구나 받을 수 있다는 뜻이라 나머지 코드는 무시한다.
_CODE_GROUPS = (("JA03", "JA0322", 6), ("JA04", "JA0410", 5))


def fetch_all(session, key: str, endpoint: str) -> list[dict]:
    rows: list[dict] = []
    page = 1
    while True:
        resp = get(session, f"{BASE}/{endpoint}",
                   params={"page": page, "perPage": PER_PAGE, "returnType": "JSON", "serviceKey": key}, timeout=90)
        if resp.status_code in (401, 403):
            raise SourceError(f"공공서비스 API 인증 실패(HTTP {resp.status_code}). 활용신청과 DATA_GO_KR_KEY 를 확인하세요.")
        try:
            body = resp.json()
        except ValueError:
            raise SourceError(f"공공서비스 API 응답이 JSON 이 아님: {redact(resp.text[:120])}") from None
        data = body.get("data")
        if data is None:
            raise SourceError(f"공공서비스 API 오류: {redact(str(body)[:160])}")
        rows.extend(data)
        total = to_int(body.get("totalCount")) or 0
        log.info("공공서비스 %s: %d/%d", endpoint, len(rows), total)
        if not data or len(rows) >= total:
            return rows
        page += 1
        time.sleep(0.4)


def _bare(org: str) -> str:
    return re.sub(r"\(재\)|\(주\)|재단법인|농업회사법인|\s", "", org)


def known_places(rows: list[dict]) -> dict[str, set[str]]:
    """시·군·구 기관 이름에서 '시군구 → 시도' 목록을 만든다. {'용산구': {'서울'}, '중구': {'서울', '부산', …}}"""
    places: dict[str, set[str]] = {}
    for row in rows:
        parts = clean(row.get("소관기관명")).split()
        if clean(row.get("소관기관유형")) == "시군구" and len(parts) >= 2 and parts[0] in SIDO:
            places.setdefault(parts[1], set()).add(SIDO[parts[0]])
    return places


def region(org: str, org_type: str, places: dict[str, set[str]] | None = None) -> tuple[str, str]:
    """기관 이름 → (시도, 시군구). 전국 단위 기관이면 빈 값.

    '서울특별시 강남구' → ('서울', '강남구'), '용산구시설관리공단' → ('서울', '용산구')
    """
    if org_type not in LOCAL_TYPES:
        return "", ""
    parts, flat = org.split(), _bare(org)
    if org_type == "시군구" and len(parts) >= 2 and parts[0] in SIDO:
        return SIDO[parts[0]], parts[1]
    if flat in ORG_PLACE:
        return ORG_PLACE[flat]
    sido = next((short for full, short in SIDO.items() if flat.startswith(full)), "")
    if org_type in ("광역시도", "교육청"):
        return sido, ""
    sido = sido or next((short for key, short in _SHORT.items() if flat.startswith(key)), "")
    # 이름에 시·군·구가 들어 있으면 그곳, 같은 이름이 여러 시도에 있으면 시도를 알 때만
    for name in sorted(places or {}, key=len, reverse=True):
        homes = places[name]
        if name in flat and (sido in homes if sido else len(homes) == 1):
            return sido or next(iter(homes)), name
    if not sido:  # '노원문화재단' → 노원구
        for name in sorted(places or {}, key=len, reverse=True):
            if len(name) > 2 and len(places[name]) == 1 and flat.startswith(name[:-1]):
                return next(iter(places[name])), name
    return sido, ""


def limits(cond: dict | None) -> set[str]:
    """이 혜택이 실제로 가려 받는 자격 코드. 소득 상한이 중위 75% 아래면 '소득'을 넣는다."""
    cond = cond or {}
    out: set[str] = set()
    for prefix, none_code, most in _CODE_GROUPS:
        on = {c for c, v in cond.items() if c.startswith(prefix) and c != none_code and v == "Y"}
        if cond.get(none_code) != "Y" and 0 < len(on) <= most:
            out |= on
    if cond.get("JA0201") == "Y" and not any(cond.get(c) == "Y" for c in ("JA0203", "JA0204", "JA0205")):
        out.add("소득")
    return out


def audience(row: dict, cond: dict | None) -> list[str]:
    text = _NOT_TARGET.sub(" ", " ".join(clean(row.get(k)) for k in ("서비스명", "서비스목적요약")))
    target = _NOT_TARGET.sub(" ", clean(row.get("지원대상")))[:300]
    codes_on, users, age = limits(cond), split_tags(row.get("사용자구분")), age_range(cond)
    out = [name for name, codes, rx in _AUD_RX if rx.search(text) or rx.search(target) or codes_on & set(codes)]
    if age and 15 <= age[0] <= 20 and 25 <= age[1] <= 40:
        out.append("청년")
    if age and age[0] >= 60:
        out.append("어르신")
    if "소상공인" in users:
        out.append("소상공인·기업")
    if "법인/시설/단체" in users:
        out.append("법인·단체")
    return list(dict.fromkeys(out))


def age_range(cond: dict | None) -> list[int] | None:
    lo, hi = to_int((cond or {}).get("JA0110")), to_int((cond or {}).get("JA0111"))
    lo = lo if lo and lo > 0 else 0
    hi = hi if hi and hi < 100 else 0  # 100 이상은 상한 없음
    return [lo, hi] if lo or hi else None


def split_tags(value) -> list[str]:
    return [t for t in (clean(x) for x in re.split(r"\|\||,", str(value or ""))) if t]


def apply_url(value) -> str:
    """온라인신청사이트URL 은 여러 개가 ||로 이어지거나 http 가 빠진 채로 온다. 첫 번째 것만 쓴다."""
    first = next((x for x in split_tags(value) if "." in x), "")
    if not first or re.search(r"\s", first):
        return ""
    return first if re.match(r"https?://", first) else "https://" + first


_VIEW_URL = re.compile(r"https://plus\.gov\.kr/portal/benefitV2/benefitTotalSrvcList/benefitSrvcDtl\?svcSeq=(\d+)&bnefType=all&svcId=(\w+)")


def rough(n: int) -> int:
    """조회수는 앞 두 자리만 남긴다. 매일 조금씩 바뀌는 숫자 때문에 만 줄이 통째로 새로 저장되는 일을 막는다."""
    step = 10 ** max(0, len(str(n)) - 2)
    return n // step * step


def short_due(value) -> str:
    """'○ 정기신청 : 5.1.~5.31. ○ 반기신청 …' → '정기신청 : 5.1.~5.31. 등'"""
    parts = [clean(x).lstrip("-·*: ") for x in re.split(r"[○●■□▶ㅇ◦]|\n|(?<!\d)\s-\s(?!\d)", clean_block(value))]
    parts = [x for x in parts if len(x) > 1]
    if not parts:
        return ""
    first = shorten(parts[0], 40)
    return first + " 등" if len(parts) > 1 and not first.endswith(("…", "등")) else first


def normalize(row: dict, cond: dict | None = None, places: dict[str, set[str]] | None = None) -> tuple[dict, dict]:
    """공식 API 의 한 건(목록 + 상세) → (목록용, 상세용)."""
    sid, name = clean(row.get("서비스ID")), clean(row.get("서비스명"))
    org, org_type = clean(row.get("소관기관명")), clean(row.get("소관기관유형"))
    field, summary = clean(row.get("서비스분야")), re.sub(r"^[○●■□▶ㅇ*\-\s]+(?=\S)", "", clean(row.get("서비스목적요약")))
    sido, sgg = region(org, org_type, places)
    item = {
        "id": sid, "name": name, "sum": shorten(summary, 90), "org": org,
        "topic": classify(name, summary, org, field),
        "kind": split_tags(row.get("지원유형")), "who": audience(row, cond),
        "due": short_due(row.get("신청기한")), "views": rough(to_int(row.get("조회수")) or 0),
        "reg": to_iso(row.get("등록일시")) or "",
    }
    if sido:
        item["sido"] = sido
    if sgg:
        item["sgg"] = sgg
    if org_type in LOCAL_TYPES and not sido:
        item["local"] = 1  # 지방 기관인데 이름에서 지역을 못 찾음
    age = age_range(cond)
    if age:
        item["age"] = age
    url = clean(row.get("상세조회URL"))
    seq = _VIEW_URL.fullmatch(url)
    if seq and seq.group(2) == sid:  # 주소는 번호 하나로 다시 만들 수 있다(app.js 의 serviceUrl)
        item["seq"], url = int(seq.group(1)), ""
    detail = {
        "id": sid, "sum": summary if len(summary) > len(item["sum"]) else "", "dept": clean(row.get("부서명")), "field": field,
        "target": clean_block(row.get("지원대상")), "criteria": clean_block(row.get("선정기준")),
        "content": clean_block(row.get("지원내용")), "how": clean_block(row.get("신청방법")),
        "due": clean_block(row.get("신청기한")), "docs": clean_block(row.get("구비서류")),
        "where": clean(row.get("접수기관")), "tel": ", ".join(clean(t.replace("/", " ")) for t in split_tags(row.get("전화문의"))),
        "apply": apply_url(row.get("온라인신청사이트URL")), "url": url,
        "upd": to_iso(row.get("수정일시")) or "",
    }
    return item, {k: v for k, v in detail.items() if v}


def shard_of(service_id: str) -> int:
    """화면(app.js)의 shardOf 와 같은 계산. 숫자가 아닌 ID도 있어 글자 코드로 더한다."""
    h = 0
    for ch in service_id:
        h = (h * 31 + ord(ch)) % 1_000_003
    return h % SHARDS


EMPTY = ("", "없음", "해당없음", "해당 없음", "-")
_TRIAL = re.compile(r"시연\s?테스트")  # 정부24가 시스템을 시험하려고 넣어 둔 줄이 섞여 있다


def assemble(rows: list[dict], extras: dict[str, dict], conds: dict[str, dict]) -> tuple[list[dict], list[dict]]:
    """목록에 상세(구비서류·온라인신청 등 목록에 없는 칸)와 지원조건을 붙여 저장할 모양으로 만든다."""
    items, details, seen, places = [], [], set(), known_places(rows)
    for row in rows:
        sid = clean(row.get("서비스ID"))
        name = clean(row.get("서비스명"))
        if not sid or sid in seen or not name or _TRIAL.search(name):
            continue
        seen.add(sid)
        full = {**extras.get(sid, {}), **{k: v for k, v in row.items() if clean(v) not in EMPTY}}
        item, detail = normalize({k: ("" if clean(v) in EMPTY else v) for k, v in full.items()}, conds.get(sid), places)
        items.append(item)
        details.append(detail)
    items.sort(key=lambda x: x["id"])
    details.sort(key=lambda x: x["id"])
    return items, details


def collect(session, key: str) -> tuple[list[dict], list[dict]]:
    got = {name: fetch_all(session, key, name) for name in ("serviceList", "serviceDetail", "supportConditions")}
    for name, rows in got.items():
        if len(rows) < MIN_EXPECTED:
            raise SourceError(f"공공서비스 {name} 이 {len(rows)}건뿐이라 저장하지 않음")
    extras, conds = ({clean(r.get("서비스ID")): r for r in got[name]} for name in ("serviceDetail", "supportConditions"))
    return assemble(got["serviceList"], extras, conds)

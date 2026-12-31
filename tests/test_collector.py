import json
from datetime import date
from pathlib import Path
from urllib.parse import quote, quote_plus, urlencode

import pytest

from collector import agenda, build, common, press, services, topics

FIX = Path(__file__).parent / "fixtures"

ROW = {
    "등록일시": "20201217142613", "부서명": "장려세제과", "사용자구분": "가구", "서비스ID": "105100000001",
    "서비스명": "근로·자녀장려금", "서비스목적요약": "소득과 재산이 적은 근로소득자에게 근로장려금을, 자녀가 있을 경우 자녀장려금 지급",
    "서비스분야": "주거·자립", "선정기준": "○ 요건\r\n\r\n\r\n- 소득요건", "소관기관명": "국세청", "소관기관유형": "중앙행정기관",
    "수정일시": "20260430093900", "신청기한": "○ 정기신청 : 5.1.~5.31.", "신청방법": "기타 온라인신청", "전화문의": "관할 세무서",
    "접수기관": "관할 세무서", "조회수": "2434939", "지원내용": "최대 165만 원", "지원대상": "근로소득이 있는 가구", "지원유형": "현금",
    "상세조회URL": "https://plus.gov.kr/x?svcId=1051",
}


# ---------- 공통
def test_dates_and_text():
    assert common.to_iso("2026.12.29") == "2026-12-29"
    assert common.to_iso("20260430093900") == "2026-04-30"
    assert common.to_iso("상시") is None
    assert common.clean(" 가&amp;나\n 다 ") == "가&나 다"
    assert common.clean_block("가\r\n\r\n\r\n\r\n나  다 ") == "가\n\n나 다"


def test_redact_hides_key():
    assert "SECRET" not in common.redact("https://x?page=1&serviceKey=SECRET&z=1")
    assert "SECRET" not in common.redact("Authorization: Infuser SECRET")


KEY = "abcd+EFGH/ijkl1234=="  # 시험용으로 지어낸 키
no_key_in = lambda text: not any(part in text for part in ("abcd", "EFGH", "ijkl1234"))  # noqa: E731


def test_redact_hides_key_in_every_form(monkeypatch):
    monkeypatch.setenv("DATA_GO_KR_KEY", KEY)
    once = quote(KEY, safe="")
    for text in (KEY, once, quote(once, safe=""), quote_plus(KEY), f"https://x?serviceKey={once}&page=1", json.dumps({"msg": KEY})):
        assert no_key_in(common.redact(f"앞 {text} 뒤")), text


def test_key_never_reaches_files(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_GO_KR_KEY", KEY)
    with pytest.raises(common.SourceError) as e:
        common.write_rows(tmp_path / "a.json", [{"url": "https://x?k=" + quote(KEY, safe="")}])
    assert no_key_in(str(e.value)) and list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("answer", ["끊김", "500", "401", "글", "오류"])
def test_failed_service_run_leaks_nothing(tmp_path, monkeypatch, caplog, capfd, answer):
    """키가 틀리거나 서버가 이상할 때도 로그와 meta.json 에 키가 남지 않는다."""
    monkeypatch.setenv("DATA_GO_KR_KEY", KEY)
    monkeypatch.setattr(common.time, "sleep", lambda s: None)
    caplog.set_level("INFO")

    class Session:
        def get(self, url, params=None, timeout=None):
            if answer == "끊김":
                raise common.requests.ConnectionError(f"Max retries exceeded with url: /serviceList?{urlencode(params)} (Caused by reset)")
            return {"500": FakeResp(KEY, 500), "401": FakeResp(KEY, 401), "글": FakeResp(f"<html>{KEY}"), "오류": FakeResp(body={"msg": f"{KEY} 등록되지 않은 인증키"})}[answer]

    done = build.build(tmp_path, only={"services"}, session=Session())
    seen = caplog.text + "".join(capfd.readouterr()) + (tmp_path / "meta.json").read_text(encoding="utf-8")
    assert done["sources"]["services"]["ok"] is False and "services 실패" in seen and no_key_in(seen)


def test_get_keeps_trying_when_connection_drops(monkeypatch):
    waits, tries = [], []
    monkeypatch.setattr(common.time, "sleep", waits.append)

    class Flaky:
        def get(self, url, **kwargs):
            tries.append(url)
            if len(tries) < 5:
                raise common.requests.ConnectionError("Connection reset by peer")
            return FakeResp("ok")

    assert common.get(Flaky(), "https://x").text == "ok" and waits == [2, 4, 8, 16]
    tries.clear()
    with pytest.raises(common.SourceError):
        common.get(Flaky(), "https://x", attempts=4)


def test_api_key_accepts_encoded(monkeypatch):
    monkeypatch.setenv("DATA_GO_KR_KEY", "ab%2Bc%3D%3D")
    assert common.api_key() == "ab+c=="


# ---------- 보도자료
def test_parse_press_list():
    rows = press.parse_list((FIX / "press_list.html").read_text(encoding="utf-8"))
    assert [r["id"] for r in rows] == ["156795760", "156795001"]
    assert rows[0]["org"] == "교육부" and rows[0]["date"] == "2026-12-29"
    assert press.finish(rows[0]).get("sum") is None  # 본문이 제목뿐이면 요약을 비운다
    assert press.finish(rows[1])["sum"] == "임차인 보호를 위해 공공주택 매입을 확대한다."


def test_summary_drops_repeated_title_and_titles_of_ministers():
    body = "가나 지원 확대 - 오늘(18일) 부제 - □ 교육부(장관 홍길동, 이하 교육부)는 2027년부터 가나 지원을 두 배로 늘린다고 밝혔다."
    assert press.summarize("가나 지원 확대", body) == "교육부는 2027년부터 가나 지원을 두 배로 늘린다고 밝혔다."
    assert press.summarize("가나 지원 확대", "가나 지원 확대 교육부는 내년부터 지원 금액을 늘린다.") == "교육부는 내년부터 지원 금액을 늘린다."


def test_summary_starts_at_first_real_sentence():
    s = press.summarize
    assert s("가", "산사태 대응 \"주민 안전 지킴이\" -서부지방산림청은 산사태에 대비해 순찰을 늘렸다고 밝혔다.여름철 집중호우가 잦다.", "산림청") \
        == "서부지방산림청은 산사태에 대비해 순찰을 늘렸다고 밝혔다. 여름철 집중호우가 잦다."
    assert s("가", "비전 제시소방청은 21일 기조연설을 했다고 밝혔다.", "소방청") == "소방청은 21일 기조연설을 했다고 밝혔다."
    assert s("가", "관련 보도자료 내용입니다. 자세한 내용은 첨부파일을 참고하시기 바랍니다.", "국토교통부") == ""
    assert s("가", "고용노동부는 청년 고용을 늘려 나갈 계획이다. 문 의: 청년고용기획과 홍길동(044-000-0000)", "고용노동부") == "고용노동부는 청년 고용을 늘려 나갈 계획이다."


def test_summary_drops_boilerplate_whole():
    s = lambda body: press.summarize("제목", body, "재정경제부")  # noqa: E731
    want = "재정경제부는 국채 발행 계획을 발표하였습니다."
    assert s(want + " * 자세한 내용은 첨부자료를 참고하여 주시기 바랍니다.") == want
    assert s(want + " ※ 자세한 사항은 첨부파일을 확인해주시기 바랍니다.") == want
    assert s(want + " 자세한 내용은 첨부파일 참고") == want


def test_finish_marks_major_and_topic():
    row = press.finish({"id": "1", "title": "전세사기 피해지원 종합대책 발표", "body": "", "org": "국토교통부", "date": "2026-12-28"})
    assert row["major"] == "plan" and row["topic"][0] == "housing"


def test_clean_title_drops_distribution_tags_only():
    assert press.clean_title("[5.11.월.조간] 결핵환자 조기발견") == "결핵환자 조기발견"
    assert press.clean_title("[보도자료] (참고) 업무보고") == "업무보고"
    assert press.clean_title("[12.29.보도참고자료] 가") == "가" and press.clean_title("[6.25.행사시작(10시)] 나") == "나"
    assert press.clean_title("[설명자료] 사실과 달라") == "[설명자료] 사실과 달라"
    assert press.clean_title("(주)가나 압수수색") == "(주)가나 압수수색"


def test_joint_releases_become_one():
    base = {"date": "2026-06-26", "title": "AI 범죄 대응 협의체 출범", "topic": ["tech"]}
    rows = [{**base, "id": "12", "org": "경찰청"}, {**base, "id": "9", "org": "법무부"}, {**base, "id": "13", "org": "법무부"},
            {**base, "id": "20", "org": "법무부", "date": "2026-06-27"}]
    out = press.merge_joint(rows)
    assert [(r["id"], r["org"], r.get("with")) for r in out] == [("9", "법무부", ["경찰청"]), ("20", "법무부", None)]
    assert press.merge_joint(out + rows) == out  # 다시 읽어 와도 그대로


class FakeResp:
    def __init__(self, text="", status=200, body=None):
        self.text, self.status_code, self._body = text, status, body

    def json(self):
        if self._body is None:
            raise ValueError
        return self._body


def page(rows):
    return "".join(f'<a href="/briefing/pressReleaseView.do?newsId={i}"><strong>{t}</strong>'
                   f'<span class="source"><span>{d}</span><span>{o}</span></span></a>' for i, t, d, o in rows)


def test_collect_press_stops_when_pages_repeat(monkeypatch):
    pages = {1: page([(3, "가 대책", "2026.12.29", "교육부"), (2, "나", "2026.12.28", "국방부")]), 2: page([(2, "나", "2026.12.28", "국방부")])}
    calls = []

    def fake_get(session, url, params=None, **kw):
        calls.append(params["pageIndex"])
        return FakeResp(pages[min(params["pageIndex"], 2)])

    monkeypatch.setattr(press, "get", fake_get)
    monkeypatch.setattr(press, "PAUSE", 0)
    rows = press.collect(None, date(2026, 12, 28), date(2026, 12, 29))
    assert [r["id"] for r in rows] == ["3", "2"] and calls == [1, 2]


def test_collect_press_fails_loudly_when_layout_changes(monkeypatch):
    monkeypatch.setattr(press, "get", lambda *a, **k: FakeResp("<html>다른 화면</html>"))
    with pytest.raises(common.SourceError):
        press.collect(None, date(2026, 12, 28), date(2026, 12, 29))


# ---------- 혜택
def test_normalize_service():
    item, detail = services.normalize(ROW, {"JA0110": 18, "JA0111": 65})
    assert item["id"] == "105100000001" and item["kind"] == ["현금"] and item["views"] == 2400000
    assert item["age"] == [18, 65] and item["reg"] == "2020-12-17" and "sido" not in item
    assert detail["criteria"] == "○ 요건\n\n- 소득요건" and detail["upd"] == "2026-04-30"


def test_assemble_skips_trial_rows():
    trial = {**ROW, "서비스ID": "1", "서비스명": "온라인 신청 시연 테스트(운영)1"}
    items, details = services.assemble([ROW, trial, ROW], {}, {})
    assert len(items) == len(details) == 1 and items[0]["name"] == ROW["서비스명"]


def test_assemble_adds_fields_only_the_detail_has():
    extra = {"105100000001": {"서비스ID": "105100000001", "구비서류": "신분증", "온라인신청사이트URL": "www.hometax.go.kr||https://b.go.kr",
                              "선정기준": "덮어쓰면 안 됨"}}
    items, details = services.assemble([ROW, ROW, {**ROW, "서비스ID": "2", "신청방법": "해당없음"}], extra, {})
    assert [i["id"] for i in items] == ["105100000001", "2"]
    assert details[0]["docs"] == "신분증" and details[0]["apply"] == "https://www.hometax.go.kr"
    assert details[0]["criteria"].startswith("○ 요건") and "how" not in details[1]


def test_service_url_is_kept_as_number():
    url = "https://plus.gov.kr/portal/benefitV2/benefitTotalSrvcList/benefitSrvcDtl?svcSeq=556551&bnefType=all&svcId=105100000001"
    item, detail = services.normalize({**ROW, "상세조회URL": url})
    assert item["seq"] == 556551 and "url" not in detail
    item, detail = services.normalize(ROW)
    assert "seq" not in item and detail["url"] == ROW["상세조회URL"]


def test_clean_drops_invisible_characters():
    assert common.clean("\u2022\x07\u200b예술인  지원") == "\u2022예술인 지원" and common.clean_block("가\r\n\x0c나") == "가\n나"


def test_short_due():
    assert services.short_due("○ 정기신청 : 5.1.~5.31.\n○ 반기신청\n- 상반기분") == "정기신청 : 5.1.~5.31. 등"
    assert services.short_due("2026.03.01 - 2026.05.31") == "2026.03.01 - 2026.05.31"
    assert services.short_due("상시신청") == "상시신청" and services.short_due("") == ""


def test_rough_views():
    assert [services.rough(n) for n in (0, 7, 88, 1234, 2434939)] == [0, 7, 88, 1200, 2400000]


def test_apply_url():
    assert services.apply_url("http://a.go.kr") == "http://a.go.kr"
    assert services.apply_url("주민센터 방문") == "" and services.apply_url(None) == ""


def test_region():
    places = services.known_places([{"소관기관명": n, "소관기관유형": "시군구"} for n in (
        "서울특별시 용산구", "서울특별시 노원구", "서울특별시 중구", "부산광역시 중구", "경기도 광주시", "대구광역시 동구", "부산광역시 동구")])
    where = lambda org, kind="지방출자_출연기관": services.region(org, kind, places)  # noqa: E731
    assert where("서울특별시 강남구", "시군구") == ("서울", "강남구")
    assert where("전남광주통합특별시 여수시", "시군구") == ("전남광주", "여수시")
    assert where("경기도", "광역시도") == ("경기", "") and where("대구광역시교육청", "교육청") == ("대구", "")
    assert where("국토교통부", "중앙행정기관") == ("", "")
    assert where("용산구시설관리공단") == ("서울", "용산구") and where("(재)노원문화재단") == ("서울", "노원구")
    assert where("서울특별시중구시설관리공단") == ("서울", "중구") and where("(재)대구동구교육재단") == ("대구", "동구")
    assert where("재단법인광주시문화재단") == ("경기", "광주시") and where("광주교통공사") == ("전남광주", "")
    assert where("전남신용보증재단") == ("전남광주", "") and where("알수없는재단") == ("", "")


def test_audience_follows_not_applicable_code():
    everyone = {"JA0322": "Y", "JA0410": "Y", "JA0328": "Y", "JA0411": "Y", "JA0201": "Y", "JA0205": "Y"}
    assert services.audience({"서비스명": "공용차량 무상 이용"}, everyone) == []
    assert services.audience({"서비스명": "보조기기 교부"}, {"JA0328": "Y"}) == ["장애인"]
    assert services.audience({"서비스명": "난방비 지원"}, {"JA0201": "Y", "JA0202": "Y", "JA0322": "Y"}) == ["저소득"]
    assert services.audience({"서비스명": "자산 형성", "사용자구분": "개인||법인/시설/단체"}, {"JA0110": 19, "JA0111": 34}) == ["청년", "법인·단체"]


def test_audience_ignores_words_that_are_not_recipients():
    who = lambda target, name="지원": services.audience({"서비스명": name, "지원대상": target}, None)  # noqa: E731
    assert who("귀농인(농업외 타 산업 근로자 및 사업자 제외)") == ["농어업인"]
    assert who("상시근로자 5인 미만 소상공인") == ["소상공인·기업"]
    assert who("고령군에 주소를 둔 벼 재배 농가") == ["농어업인"]
    assert who("예비창업자", "창업 보육센터 운영") == ["소상공인·기업"]
    assert who("소상공인 대환자금, 점포 임차료") == ["소상공인·기업"]
    assert who("○ 어르신 ○ 제외대상 : 근로자 ○ 장애인") == ["어르신", "장애인"]


def test_age_without_limit():
    assert services.age_range({"JA0110": 0, "JA0111": 120}) is None
    assert services.age_range({"JA0110": 65, "JA0111": 200}) == [65, 0]


def test_fetch_all_reads_every_page(monkeypatch):
    rows, asked = [{"서비스ID": str(n)} for n in range(services.PER_PAGE * 2 + 3)], []

    def page(session, url, params, **kwargs):
        asked.append(params["page"])
        start = (params["page"] - 1) * params["perPage"]
        return FakeResp(body={"data": rows[start:start + params["perPage"]], "totalCount": len(rows)})

    monkeypatch.setattr(services, "get", page)
    monkeypatch.setattr(services.time, "sleep", lambda s: None)
    assert services.fetch_all(None, "key", "serviceList") == rows and asked == [1, 2, 3]


def test_wrong_key_says_what_to_check(monkeypatch):
    monkeypatch.setattr(services, "get", lambda *a, **k: FakeResp(status=401, body={"code": -401, "msg": "인증키는 필수 항목 입니다."}))
    with pytest.raises(common.SourceError, match="활용신청과 DATA_GO_KR_KEY"):
        services.fetch_all(None, "key", "serviceList")


def test_collect_services_refuses_short_list(monkeypatch):
    monkeypatch.setattr(services, "get", lambda *a, **k: FakeResp(body={"data": [ROW], "totalCount": 1}))
    with pytest.raises(common.SourceError):
        services.collect(None, "key")


# ---------- 분야
@pytest.mark.parametrize("title,org,want", [
    ("청년 월세 특별지원 신청 접수", "국토교통부", "housing"),
    ("조류인플루엔자 방역 강화", "농림축산식품부", "agri"),
    ("최저임금 준수 근로감독 실시", "고용노동부", "jobs"),
    ("AI 반도체 연구개발 예타 통과", "과학기술정보통신부", "tech"),
    ("국군 장병 급식 개선", "국방부", "security"),
])
def test_classify(title, org, want):
    assert topics.classify(title, "", org)[0] == want


def test_classify_miscarriage_is_not_heritage():
    """유산(流産)과 유산(遺産)"""
    assert topics.classify("출산전후(유산ㆍ사산)휴가 급여", "유산·사산휴가 기간에 대한 급여", "고용노동부", "임신·출산") == ["welfare"]
    assert topics.classify("국가유산 관람료 감면", "", "국가유산청")[0] == "culture"


@pytest.mark.parametrize("title,key,word", [
    ("북부지방산림청 현장 점검", "business", "방산"), ("정부혁신 우수사례 공유", "admin", "수사"), ("소비자 피해 예방", "admin", "비자"),
    ("민생물가 점검", "climate", "생물"), ("고병원성 조류인플루엔자", "health", "병원"), ("해운대구 입학지원금", "agri", "해운"),
    ("대체불가 대한민국", "jobs", "체불"), ("평택시 지원", "safety", "택시"), ("인구구조 변화", "safety", "구조"), ("모국방문 지원", "security", "국방"),
])
def test_words_inside_other_words_do_not_count(title, key, word):
    assert word in title and word not in topics.found(key, title)
    assert word in topics.found(key, {"구조": "구조대 출동"}.get(word, word + " 관련"))  # 제 뜻으로 쓰이면 센다


def test_major_kind():
    kind = topics.major_kind
    for title in ("주택공급 확대방안 발표", "제3차 청년정책 기본계획 확정", "2027년 경제성장전략 발표", "2026년 세제개편안 발표", "노동정책 기본계획 발표",
                  "추석 특별교통대책을 시행합니다", "2027 재정경제부 예산안 편성", "방문건강관리 종합계획 수립"):
        assert kind(title) == "plan", title
    for title in ("「공인중개사법」 시행령 개정안 국무회의 의결", "인공지능 데이터센터 특별법 국회 본회의 통과", "소비자분쟁해결기준 개정안 행정예고"):
        assert kind(title) == "law", title
    for title in ("지역 상생 방안 모색 간담회", "장관, 전통시장 현장 방문", "‘○○ 대책’ 보도 관련 설명자료", "소방안전 자료 조회 서비스 제공",
                  "[차관동정] 제설대책기간 돌입", "국가전략기술 국제 동향", "중앙재난안전대책본부 1단계 가동", "기본계획 취소소송 판결 관련"):
        assert kind(title) == "", title


# ---------- 국정과제
AGENDA_PAGE = """<div class="accordion-item-wrap"><div class="accordion-item"><button>전략1 가나 확립</button><ol class="number-list">
<li value="1"><a href="https://x/govVision_1.pdf">헌법 <b>개정</b></a><span>(국조실·행안부 등)</span></li></ol></div></div>"""


def test_agenda_page():
    got = agenda.parse_page(AGENDA_PAGE)
    assert got["goals"][0]["strategies"] == [{"name": "가나 확립"}]
    assert got["tasks"][0] | {"url": ""} == {"id": 1, "no": 1, "title": "헌법 개정", "org": ["국무조정실", "행정안전부"], "goal": 1, "strategy": "가나 확립", "url": ""}


def test_agenda_text_helpers():
    assert agenda._join("점진적 확대하", "여 추진") == "점진적 확대하여 추진" and agenda._join("보장 ", "강화") == "보장 강화"
    assert agenda._notes(["* (미국) 협력 확대* (중국) 진출"]) == ["* (미국) 협력 확대", "* (중국) 진출"]
    span = lambda text, font="Light": {"text": text, "font": font}  # noqa: E731
    line = lambda *spans: {"spans": list(spans), "raw": "".join(s["text"] for s in spans)}  # noqa: E731
    assert agenda._split_head(line(span("•\x07"), span("주거 지원", "SemiBold"), span("\u2003공급 확대"))) == ("주거 지원", "공급 확대")
    assert agenda._split_head(line(span("•\x07K-스포츠\u2003"), span("대회 지원"))) == ("K-스포츠", "대회 지원")
    assert agenda.same_title("경제성장의 대동맥, 에너지고속도로의 구축", "경제성장 대동맥, 에너지고속도로 구축")
    assert not agenda.same_title("국민통합", "검찰개혁 완성")


def test_agenda_refuses_partial_result():
    with pytest.raises(common.SourceError):
        agenda.combine(agenda.parse_page(AGENDA_PAGE), {}, [])
    assert sorted(agenda.task_topics()) == list(range(1, agenda.TASK_COUNT + 1))


# ---------- 합치기
def test_build_keeps_old_data_when_source_fails(tmp_path, monkeypatch):
    rows = [{"id": "9", "date": "2026-12-01", "org": "교육부", "title": "가", "topic": ["education"]}]
    common.write_rows(tmp_path / "press" / "2026-12.json", rows)
    common.write_json(tmp_path / "meta.json", {"sources": {"press": {"ok": True, "count": 1, "from": "2026-12-01", "to": "2026-12-01"}}})

    def boom(*a, **k):
        raise common.SourceError("차단 serviceKey=SECRET")

    monkeypatch.setattr(press, "collect", boom)
    build.build(tmp_path, only={"press"}, session=object())
    meta = common.load_json(tmp_path / "meta.json", {})
    assert meta["sources"]["press"]["ok"] is False and meta["sources"]["press"]["count"] == 1
    assert "SECRET" not in json.dumps(meta)
    assert common.load_json(tmp_path / "press" / "2026-12.json", []) == rows


def test_failed_source_gets_a_second_try_at_the_end(tmp_path, monkeypatch):
    order = []

    def flaky(*args, **kwargs):
        order.append("press")
        if order.count("press") == 1:
            raise common.SourceError("접속 실패")
        return {"count": 3}

    monkeypatch.setenv("DATA_GO_KR_KEY", KEY)
    monkeypatch.setattr(build, "update_press", flaky)
    monkeypatch.setattr(build, "update_services", lambda *a: order.append("services") or {"count": 5})
    done = build.build(tmp_path, only={"press", "services"}, session=object())["sources"]
    assert order == ["press", "services", "press"]
    assert done["press"]["ok"] and done["press"]["count"] == 3 and "error" not in done["press"]


def test_build_backfills_and_splits_by_month(tmp_path, monkeypatch):
    monkeypatch.setattr(build, "kst_today", lambda: date(2026, 12, 29))
    asked = []

    def fake(session, since, until):
        asked.append((since.isoformat(), until.isoformat()))
        return [{"id": until.strftime("%m%d"), "date": until.isoformat(), "org": "교육부", "title": "교육 종합대책", "topic": ["education"], "major": "plan"}]

    monkeypatch.setattr(press, "collect", fake)
    build.build(tmp_path, only={"press"}, backfill_days=30, session=object())
    meta = common.load_json(tmp_path / "meta.json", {})
    assert asked == [("2026-11-29", "2026-12-29"), ("2026-10-30", "2026-11-28")]
    assert meta["sources"]["press"]["months"] == ["2026-12", "2026-11"]
    assert meta["sources"]["press"]["from"] == "2026-10-30"
    assert meta["counts"]["education"]["press"] == 1  # 최근 30일만 센다
    asked.clear()
    build.build(tmp_path, only={"press"}, backfill_days=0, session=object())
    assert asked == [("2026-12-25", "2026-12-29")]


def test_shard_is_stable_and_in_range():
    got = {services.shard_of(str(n)) for n in range(100000000, 100000900)}
    assert services.shard_of("105100000001") == services.shard_of("105100000001")
    assert max(got) < services.SHARDS and len(got) > 40


def test_services_stay_when_key_is_missing(tmp_path, monkeypatch):
    monkeypatch.delenv("DATA_GO_KR_KEY", raising=False)
    copy = {"ok": True, "count": 3, "via": "사본", "note": "12월 28일 기준"}
    common.write_json(tmp_path / "meta.json", {"sources": {"services": copy}})
    done = build.build(tmp_path, only={"services"}, session=object())
    assert done["tried"] == [] and common.load_json(tmp_path / "meta.json", {})["sources"]["services"] == copy
    monkeypatch.setenv("DATA_GO_KR_KEY", "k")
    monkeypatch.setattr(services, "collect", lambda *a: services.assemble([ROW], {}, {}))
    monkeypatch.setitem(copy, "count", 1)
    common.write_json(tmp_path / "meta.json", {"sources": {"services": copy}})
    build.build(tmp_path, only={"services"}, session=object())
    after = common.load_json(tmp_path / "meta.json", {})["sources"]["services"]
    assert after["count"] == 1 and "note" not in after  # 공식 API 로 바꾸면 사본 안내가 사라진다

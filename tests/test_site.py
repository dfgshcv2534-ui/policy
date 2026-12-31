"""사이트 파일(docs)이 서로 맞는지 본다."""
import re
from pathlib import Path

from collector import topics

DOCS = Path(__file__).resolve().parent.parent / "docs"
HTML, CSS, JS, EASY = ((DOCS / name).read_text(encoding="utf-8") for name in ("index.html", "style.css", "app.js", "easy.js"))


def test_every_topic_has_icon_and_short_name():
    short = re.search(r"const SHORT = \{(.*?)\};", JS)[1]
    for key in topics.KEYS:
        assert (DOCS / "icons" / f"{key}.svg").exists(), f"{key} 아이콘 없음"
        assert re.search(rf"\b{key}: '", short), f"{key} 짧은 이름 없음"


def test_every_icon_in_code_exists():
    symbols = set(re.findall(r'<symbol id="i-(\w+)"', HTML))
    assert set(re.findall(r'href="#i-(\w+)"', HTML)) | set(re.findall(r"\bic\('(\w+)'\)", JS + EASY)) <= symbols
    assert all((DOCS / "icons" / f"{name}.svg").exists() for name in re.findall(r"\b(?:pic|item)\('(\w+)'", JS + EASY))


def test_scripts_load_in_order_and_together():
    """easy.js가 먼저여야 하고, 고친 파일을 옛 파일과 섞어 받지 않게 판 번호가 같아야 한다."""
    found = re.findall(r'(style\.css|easy\.js|app\.js)\?v=(\d+)', HTML)
    assert [name for name, _ in found] == ["style.css", "easy.js", "app.js"] and len({v for _, v in found}) == 1


def test_page_loads_nothing_from_other_servers():
    """글꼴·아이콘까지 저장소에 두어, 여는 사람의 접속 기록이 다른 회사 서버에 남지 않게 한다."""
    assert not re.findall(r'<(?:script|link|img)[^>]*(?:src|href)="https?:', HTML)
    assert not re.search(r"url\(\s*['\"]?https?:|@import", CSS + (DOCS / "fonts" / "pretendard.css").read_text(encoding="utf-8"))


def test_fonts_are_complete():
    named = set(re.findall(r"url\(([\w.]+)\)", (DOCS / "fonts" / "pretendard.css").read_text(encoding="utf-8")))
    assert len(named) == 92 and named == {p.name for p in (DOCS / "fonts").glob("*.woff2")}

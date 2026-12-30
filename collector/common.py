"""수집기 공통 도구: 접속, 날짜, 글자 정리, 파일 저장."""
from __future__ import annotations

import html
import json
import logging
import os
import re
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote, quote_plus, unquote

import requests

log = logging.getLogger("collector")

KST = timezone(timedelta(hours=9))
USER_AGENT = "Mozilla/5.0 (compatible; policy-archive/0.1)"


class SourceError(Exception):
    """한 출처 전체를 포기해야 하는 오류 (인증 실패, 차단, 구조 변경 등)."""


def kst_now() -> datetime:
    return datetime.now(KST)


def kst_today() -> date:
    return kst_now().date()


def api_key() -> str | None:
    """공공데이터포털 서비스키. 인코딩 키를 넣어도 동작하도록 한 번 디코딩한다."""
    key = (os.environ.get("DATA_GO_KR_KEY") or "").strip()
    if not key:
        return None
    return unquote(key) if "%" in key else key


def _key_forms() -> set[str]:
    """서비스키가 글에 섞일 수 있는 모든 꼴 (그대로, 주소에 넣으며 바뀐 것, 두 번 바뀐 것)."""
    key = api_key()
    if not key or len(key) < 12:
        return set()
    once = {quote(key), quote(key, safe=""), quote_plus(key)}
    return {key, json.dumps(key)[1:-1], html.escape(key), *once, *(quote(k, safe="") for k in once)}


def redact(text) -> str:
    """로그에 서비스키가 찍히지 않게 가린다 (공개 저장소의 Actions 로그는 누구나 본다)."""
    text = str(text)
    for form in sorted(_key_forms(), key=len, reverse=True):
        text = text.replace(form, "***")
    return re.sub(r"(serviceKey=|Infuser\s+)[^&\s'\")]+", r"\1***", text, flags=re.I)


def make_session() -> requests.Session:
    s = requests.Session()
    s.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "ko-KR,ko;q=0.9"})
    return s


def get(session: requests.Session, url: str, *, params=None, attempts: int = 7, timeout: int = 40) -> requests.Response:
    """네트워크 오류·429·5xx 는 점점 길게 쉬었다 다시 시도하고(2·4·8·16·30·30초), 나머지 4xx 는 그대로 돌려준다.

    korea.kr 은 연결을 잇달아 끊을 때가 있어 넉넉히 시도한다.
    """
    last: Exception | None = None
    for i in range(attempts):
        try:
            resp = session.get(url, params=params, timeout=(15, timeout))  # 연결은 15초까지만 기다린다
            if resp.status_code < 500 and resp.status_code != 429:
                return resp
            last = RuntimeError(f"HTTP {resp.status_code}")
        except requests.RequestException as e:
            last = e
        if i < attempts - 1:
            log.info("다시 시도 %d/%d (%s)", i + 1, attempts - 1, type(last).__name__ if isinstance(last, requests.RequestException) else last)
            time.sleep(min(30, 2 ** (i + 1)))
    raise SourceError(f"{url} 요청 실패: {redact(last)}")


# 화면에 보이지 않는 제어 문자(한글·PDF 에서 붙여 넣을 때 딸려 온다)
_INVISIBLE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]")


def clean(value) -> str:
    """한 줄로 정리한 글자."""
    if value is None:
        return ""
    return re.sub(r"\s+", " ", _INVISIBLE.sub("", html.unescape(str(value)))).strip()


def clean_block(value) -> str:
    """줄바꿈은 살리고 군더더기 공백·빈 줄만 없앤 글."""
    if value is None:
        return ""
    text = _INVISIBLE.sub("", html.unescape(str(value)).replace("\r\n", "\n")).replace("\r", "\n").replace("\u00a0", " ")
    text = "\n".join(re.sub(r"[ \t]+", " ", line).rstrip() for line in text.split("\n"))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def shorten(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def to_iso(value) -> str | None:
    """'2026.12.29', '20261229', '20261229142613' → '2026-12-29'. 날짜가 아니면 None."""
    digits = re.sub(r"\D", "", str(value or ""))[:8]
    if len(digits) != 8:
        return None
    try:
        return date(int(digits[:4]), int(digits[4:6]), int(digits[6:])).isoformat()
    except ValueError:
        return None


def to_int(value) -> int | None:
    text = re.sub(r"[,\s]", "", str(value if value is not None else ""))
    return int(float(text)) if re.fullmatch(r"-?\d+(\.\d+)?", text) else None


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _replace(path: Path, text: str) -> None:
    """임시 파일에 쓰고 바꿔 끼운다. 저장한 자료는 공개되므로 서비스키가 섞였으면 저장하지 않는다."""
    if any(form in text for form in _key_forms()):
        raise SourceError(f"{path.name} 에 서비스키가 섞여 있어 저장하지 않음")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def write_json(path: Path, data) -> None:
    _replace(path, json.dumps(data, ensure_ascii=False, indent=1) + "\n")


def write_rows(path: Path, rows: list) -> None:
    """한 줄에 한 건씩 저장한다. 매일 커밋해도 바뀐 줄만 차이로 남는다."""
    lines = [json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows]
    _replace(path, "[\n" + ",\n".join(lines) + "\n]\n")

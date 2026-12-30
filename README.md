# 정책 저장소

[![정책 저장소 첫 화면](docs/icons/share.png)](https://dfgshcv2534-ui.github.io/policy/)

**사이트 열기**: https://dfgshcv2534-ui.github.io/policy/

우리나라 정부 정책을 한곳에서 찾는 사이트예요. **국정과제**(정부가 하겠다고 정한 일), **부처 발표**(그래서 내놓은 대책과 법령 개정), **혜택·지원 제도**(내가 받을 수 있는 것)를 14개 분야로 함께 묶었어요.

정부가 운영하는 서비스가 아니에요. 자격·금액·기한은 신청하기 전에 원문으로 확인하세요.

## 화면

- **홈**: 검색창과 분야 14개, 오늘 나온 발표, 새 대책·법령, 대상별 혜택, 많이 찾는 혜택이 나와요. 분야를 누르거나 검색하면 혜택·발표·국정과제가 몇 건씩인지 함께 보여줘요. 찾은 화면의 주소를 복사해 두면 그대로 다시 열려요.
- **발표**: 부처 보도자료를 날짜순으로 보여줘요. 분야·부처·종류(대책·계획 / 법령 개정)로 거를 수 있어요.
  - 처음에는 최근 두 달만 받아요. **지난 발표까지 모두 찾기**를 누르면 2025년 6월까지 찾아요.
  - 여러 부처가 같은 날 같은 제목으로 낸 합동 발표는 하나로 묶고, 함께 낸 부처를 적어요.
- **혜택**: 분야·지역(시·군·구까지)·대상·지원 형태로 거르고, 조회 많은 순이나 새로 등록된 순으로 봐요. 지역을 고르면 그 지역 → 시·도 → 전국 순으로 나와요. 고른 지역은 다음에 열 때도 남아 있고, 홈에서 검색할 때도 적용돼요.
- **국정과제**: 123개 과제의 목표·주요 내용·기대 효과와, 비슷한 낱말이 나온 발표·혜택을 함께 보여줘요. **대상별로 보기**에서 청년·어르신·소상공인처럼 정부가 대상별로 뽑아 둔 과제를 볼 수 있어요.
- **보관함**: 보관한 정책은 이 브라우저에만 저장돼요.
- **표로 복사**: 지금 보이는 목록을 표로 복사해 한글이나 엑셀에 붙여넣어요(한 번에 500건까지).
- 휴대폰에서 브라우저 메뉴의 **홈 화면에 추가**를 누르면 앱처럼 쓸 수 있어요.

## 자료 출처

| 자료 | 어디서 | 어떻게 |
|---|---|---|
| 부처 발표 | [정책브리핑 보도자료](https://www.korea.kr/briefing/pressReleaseList.do) | 공개 목록을 하루 두 번 읽어요. 제목·부처·날짜·짧은 요약과 원문 주소만 남기고 본문은 저장하지 않아요. 2025년 6월 4일(이재명 정부 출범)부터예요. |
| 국정과제 | [정책브리핑 이재명정부 123대 국정과제](https://www.korea.kr/govVision/) | 소개 페이지의 목록과 공식 책자(PDF)를 맞춰 보고 저장해요. |
| 혜택 | 행정안전부 [대한민국 공공서비스(혜택) 정보](https://www.data.go.kr/data/15113968/openapi.do) | 공공데이터포털 API로 하루 한 번 받아요. 이용허락범위 제한이 없는 자료예요. |

## 처음 설정 (한 번만)

1. **공공데이터포털 활용신청**: [대한민국 공공서비스(혜택) 정보](https://www.data.go.kr/data/15113968/openapi.do)에서 활용신청을 눌러요. 다른 서비스에 쓰던 키가 있으면 그 키를 그대로 쓰지만, 활용신청은 따로 해야 해요.
2. **서비스키를 Secret으로 등록**: 레포 **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `DATA_GO_KR_KEY`
   - Secret: 마이페이지의 **일반 인증키(Decoding)**. Encoding 키를 넣어도 동작해요.
   - ⚠️ 키를 코드, 이슈, 채팅에 붙여넣지 마세요.
3. **GitHub Pages 켜기**: **Settings → Pages → Build and deployment**
   - Source: `Deploy from a branch`
   - Branch: `main`, 폴더: `/docs` → Save
   - GitHub 무료 요금제에서는 저장소가 **공개**여야 Pages를 켤 수 있어요.
4. **첫 수집 실행**: **Actions → 정책 자료 업데이트 → Run workflow**

이후에는 매일 06:23·18:23(KST)에 자동으로 실행돼요. 혜택은 아침에만 받아요. GitHub 사정으로 조금 늦어질 수 있어요.

키가 없거나 만료돼도 발표는 갱신돼요. 이때 혜택은 마지막으로 받은 자료를 그대로 보여줘요.

## 알아둘 점

- **분야·대상·대책 표시는 자동으로 붙인 거예요.** 제목과 요약의 낱말, 담당 부처, 정부24의 자격 코드로 나누기 때문에 틀릴 수 있어요. "지**방산**림청"이 방산으로 잡히는 것 같은 우연은 건너뛸 말 목록으로 막아요. 잘못 나뉜 것을 발견하면 `collector/topics.py`(분야·대책)와 `collector/services.py`(대상)의 목록에 낱말을 더하면 돼요.
- **나이는 정부24에 등록된 값이라 실제와 다를 때가 많아요.** 예를 들어 삼척사랑상품권은 19세부터로 등록돼 있지만 글에는 만 14세 이상이라고 적혀 있어요. 그래서 지원 대상·선정 기준·지원 내용에 같은 나이가 없으면 "글에 없는 나이라 실제 조건과 다를 수 있어요"라고 함께 적어요.
- 국정과제의 분야는 123개를 하나씩 보고 나눴어요(`collector/agenda.py`).
- **서비스키는 GitHub Secret에만 있어요.** 수집할 때만 꺼내 쓰고, 로그에 찍히면 가리고, 자료에 섞이면 저장하지 않아요. 키를 쓰는 작업에는 꼭 필요한 패키지만 설치해요.
- 정책브리핑이 화면 구조를 바꾸면 발표 수집이 멈춰요. 이때 지난 자료는 그대로 두고 실행이 실패로 표시돼요.
- 정책브리핑이 가끔 접속을 받지 않아요. 시간을 두고 여러 번 시도하고, 그래도 안 되면 다음 실행이 빠진 날까지 이어서 받아요.
- 한 출처가 실패해도 나머지는 갱신돼요. 혜택이 갑자기 20% 넘게 줄면 응답이 잘린 것으로 보고 저장하지 않아요.
- 국정과제는 거의 바뀌지 않아서 자동 실행에 넣지 않았어요. 새로 읽으려면 `pip install -r requirements-agenda.txt`를 한 다음 `python -m collector --only agenda`를 돌리세요.

## 로컬에서 돌려보기

```bash
pip install -r requirements.txt pytest
python -m pytest -q
python -m collector --only press --backfill-days 0          # 최근 발표만 갱신
DATA_GO_KR_KEY=발급받은키 python -m collector --only services  # 혜택 갱신
python -m http.server -d docs 8000                           # http://localhost:8000
```

## 구조

```
collector/
  press.py      정책브리핑 보도자료 목록 읽기, 요약 다듬기, 합동 발표 묶기
  services.py   공공서비스(혜택) API, 지역·대상·나이 판정
  agenda.py     국정과제 목록(페이지)과 내용(PDF) 읽기, 대상별 과제
  topics.py     14개 분야 분류, 대책·법령 골라내기
  common.py     날짜·글 다듬기, 재시도, 키 가리기
  build.py      합치기, 달별로 나눠 저장, 실패한 출처는 지난 자료 유지
docs/           GitHub Pages로 배포되는 사이트 (index.html, app.js, style.css)
docs/fonts/     글꼴(Pretendard). 쓰는 글자가 든 조각만 내려받아요
docs/icons/     아이콘, 앱 아이콘, 공유할 때 보이는 그림
docs/data/      meta.json, agenda*.json, services.json, services/00~63.json, press/달.json, press/major.json
tests/          수집 규칙과 저장된 자료 점검
.github/workflows/update.yml   매일 06:23·18:23 KST 수집 후 커밋
```

## 글꼴과 아이콘

- 글꼴: [Pretendard](https://github.com/orioncactus/pretendard) 1.3.9, SIL Open Font License 1.1 (`docs/fonts/LICENSE.txt`)
- 아이콘: Microsoft [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons), MIT License (`docs/icons/LICENSE.txt`). 의료·농수산·문화 아이콘과 로고는 직접 그렸어요.
- 글꼴과 아이콘을 저장소에 함께 두어서, 사이트를 열 때 다른 회사 서버에 접속하지 않아요.

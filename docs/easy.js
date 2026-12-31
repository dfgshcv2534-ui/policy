/* 쉬운 그림. 혜택을 한눈에 보는 그림, 어려운 말과 쉬운 설명에 붙는 그림, 어림 계산을 만든다. app.js보다 먼저 불러온다 */
window.Easy = (() => {
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n || 0).toLocaleString('ko-KR');
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;  // 글자색을 따르는 아이콘
const pic = (n, size) => `<img src="icons/${n}.svg" alt="" width="${size}" height="${size}">`;  // 색 아이콘
const phones = html => html.replace(/(^|[^\d-])((?:0\d{1,2}-\d{3,4}|1\d{3})-\d{4})(?!\d)/g, (_, before, n) => `${before}<a href="tel:${n}">${n}</a>`);
// 줄 끝에서 갈라지면 읽기 어려운 것을 붙여 둔다. 85㎡, 50%까지, (석 달)에, 가~마, 시·군·구 / 약 1억 3,500만 원, 3만 5,000명, 1월 7일
const glue = s => s.replace(/\d(?=㎡)|[%)’”](?=(?:<\/b>)?[가-힣])/g, '$&\u2060').replace(/([가-힣])([~·])(?=[가-힣])/g, '$1\u2060$2\u2060')
  .replace(/\d[억만천백]? (?=[원명])|\d[억만] (?=\d)|\d월 (?=\d+일)|약 (?=\d)/g, m => m.trimEnd() + '\u00a0');
const rich = s => phones(glue(esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')));  // 손으로 쓴 글. **굵게**를 살리고, 전화번호는 누르면 걸리게 한다

/* ---------- 금액 ---------- */
const TEN = { 십: 10, 백: 100, 천: 1000 };
const MONEY = String.raw`\d[\d,]*(?:\.\d+)?(?:\s*[십백천만억]+(?:\s*\d[\d,]*)?)*\s*원`;
// '1억 2천만원', '1,000천원', '30백만원'을 숫자로
function won(s) {
  let total = 0, cur = 0, n = null;
  for (const [t] of s.replace(/(\d)\.(\d{3})(?=\D|$)/g, '$1,$2').matchAll(/\d[\d,]*(?:\.\d+)?|[십백천만억]/g)) {
    if (/\d/.test(t)) { cur += n ?? 0; n = Number(t.replace(/,/g, '')); }
    else if (TEN[t]) { cur += (n ?? 1) * TEN[t]; n = null; }
    else { total += (cur + (n ?? 0) || 1) * (t === '만' ? 1e4 : 1e8); cur = 0; n = null; }
  }
  return Math.round(total + cur + (n ?? 0));
}
function krw(v) {
  v = Math.round(v);
  const eok = Math.floor(v / 1e8), man = Math.floor(v % 1e8 / 1e4), rest = v % 1e4;
  return [eok && num(eok) + '억', man && num(man) + '만', (rest || !v) && num(rest)].filter(x => x !== 0 && x !== false).join(' ') + (rest || !v ? '원' : ' 원');
}
// 공문서 단위(290천원, 30백만원)는 읽기 쉬운 단위로 바꾼다
const plain = s => s.replace(/(\d[\d,]*(?:\.\d+)?)\s*(천|백만)\s*원/g, (m, n) => (Number(n.replace(/,/g, '')) >= 10 ? krw(won(m)) : m));
const loud = html => html.replace(new RegExp(`(?:(?:월|연|최대|총|1인당|1회당?)\\s*)?${MONEY}|\\d[\\d,.]*\\s*%`, 'g'), '<b>$&</b>');  // 금액과 비율을 굵게

/* ---------- 원문에서 한 줄 고르기 ---------- */
const strip = s => s.trim().replace(/^(?:[○ㅇ❍◦●◎◯⚪■□▣◆◇▶▷►▸▹‣➤⦁•\ue000-\uf8ffㆍ·∙‧․⋅・･▪*＊※☞]+\s*|[oO]\s+|[-–—−⁃‐\u00ad]+\s*(?=\D)|\(?\d{1,2}[.)]\s+|[①-⑳]\s*|[가나다라마바사아자차카타파하][.)]\s+)+/, '').trim();
const LABEL = /^[<〈\[【「(]?\s*(?:지원|신청|사업|가입|이용|교육|모집|서비스|선정|급여|세부|주요)?\s?(?:대상자?|자격|내용|사항|금액|기준|규모|한도|요건|조건)(?:\s?및\s?\S{2,4})?\s*[>〉\]】」)]?\s*(?:[:：]\s*|$)|^[<〈\[【「(]\s*(?:지원|신청|사업|가입|이용|교육|모집|서비스|선정|급여|주요)?\s?(?:대상자?|자격|내용|사항|금액|기준)\s*[>〉\]】」)]\s*/;
const SIDE = /^(?:신청|접수|문의|제외|유의|단[,.]|방법|기간|절차|근거|목적|사업\s?목적|서류|구비)/;
const TITLED = /(?:사업|안내|지원|서비스|제도|프로그램|현황|개요)$/;  // 제목처럼 끝나는 짧은 줄
const FUND = /사업비|예산|국비|도비|시비|군비|구비|지방비|매출|소득|재산|보증금/;  // 받는 돈이 아닌 금액이 나오는 줄
const short = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '').replace(/[,·(\s]+$/, '') + '…');
const linesOf = text => String(text || '').split(/\r?\n/).map(l => strip(strip(l).replace(LABEL, ''))).filter(Boolean);
// 짧은 글은 그대로, 긴 글은 뜻이 담긴 첫 줄만 보여주고 나머지는 아래 원문으로 보낸다
function gist(text, money) {
  const all = linesOf(text);
  if (all.join('').length <= 90 && all.length <= 3) return { lines: all, whole: true };
  const good = all.filter(l => !SIDE.test(l) && l.length > 5 && !/[:：]$|^\([^()]*\)$/.test(l));
  const line = (money && good.find(l => l.length <= 100 && new RegExp(MONEY).test(l) && !FUND.test(l))) || good.find(l => l.length > 25 || !TITLED.test(l)) || good[0] || all[0] || '';
  return { lines: [short(line, 90)], whole: false };
}

/* ---------- 신청 기한 읽기 ---------- */
const DAY = 864e5;
const today = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
const dayText = (d, year = d.getFullYear() !== new Date().getFullYear()) => `${year ? d.getFullYear() + '년 ' : ''}${d.getMonth() + 1}월 ${d.getDate()}일`;
// '2026.1.19~2026.12.18', '2026년 5월 22일 ~ 6월 22일', '20260101~20261231' 같은 기간을 모두 찾는다
function spans(text) {
  const t = String(text || '').replace(/\([일월화수목금토]\)/g, ' ').replace(/\d{1,2}\s*:\s*\d{2}|\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?(?![군구가-힣])/g, ' ')
    .replace(/(^|\D)(20\d\d)(0[1-9]|1[0-2])([0-2]\d|3[01])(?!\d)/g, '$1$2.$3.$4').replace(/(\d)\s*년/g, '$1.').replace(/(\d)\s*월/g, '$1.').replace(/(\d)\s*일(?!부)/g, '$1 ');
  const out = [], re = /(20\d\d)\s*[.\-/]\s*(\d{1,2})(?:\s*[.\-/]\s*(\d{1,2}))?\s*\.?\s*(?:부터|[~∼～〜]| [-–—] |[-–—](?=20\d\d))\s*(?:(20\d\d)\s*[.\-/]\s*(\d{1,2})(?!\d)(?:\s*[.\-/]\s*(\d{1,2}))?|(\d{1,2})\s*[.\-/]\s*(\d{1,2})?)/g;
  for (const m of t.matchAll(re)) {
    const [y, mo, d, y2, a, b, c, e] = m.slice(1).map(x => Number(x) || 0), mo2 = a || c, d2 = b || e;
    if (!mo || mo > 12 || !mo2 || mo2 > 12 || d > 31 || d2 > 31) continue;
    const from = new Date(y, mo - 1, d || 1); let to = new Date(y2 || y, d2 ? mo2 - 1 : mo2, d2 || 0);
    if (to < from && !y2) to = new Date(y + 1, d2 ? mo2 - 1 : mo2, d2 || 0);
    if (to >= from && to - from < 12 * 366 * DAY) out.push({ from, to });
  }
  return out;
}
// 해마다 같은 달에 받는 신청('매년 1~2월', '분기별(3,6,9,12월)')에서 달을 찾는다. 달이 뚜렷하지 않으면 빈 배열
function monthsOf(text) {
  const t = String(text || '');
  if (!t || t.length > 80 || /20\d\d|'\d\d년|’\d\d년|개월|연중|상시|수시|전년|익년|차년|다음\s?해|매월|이내|\d\s*일/.test(t)) return [];
  const on = new Set();
  const rest = t.replace(/(\d{1,2})\s*월?\s*(?:초|중순|중|말|경)?\s*[~∼～〜-]\s*(?:익월\s*)?(\d{1,2})\s*월/g, (_, a, b) => { a = +a; b = +b; if (a >= 1 && a <= 12 && b >= 1 && b <= 12) for (let i = a; ; i = i % 12 + 1) { on.add(i); if (i === b) break; } return ' '; });
  if (!on.size && /월\s*(?:초|중순|중|말|경)?\s*까지/.test(rest)) return [];  // '3월까지'만으로는 언제 시작하는지 모른다
  for (const m of rest.matchAll(/((?:\d{1,2}\s*[,·ㆍ/]\s*)*\d{1,2})\s*월/g)) for (const x of m[1].match(/\d{1,2}/g)) if (+x >= 1 && +x <= 12) on.add(+x);
  return on.size && on.size < 12 ? [...on].sort((a, b) => a - b) : [];
}

/* ---------- 금액 목록을 막대로 ---------- */
const PRE = '(?:매월|매년|월|연간|연|1인당|1인|인당|가구당|세대당|1회당|1회|회당|분기별|분기|반기별|반기|학기당|학기별|최대|최고|각각|각|1명당|명당|시간당)';
const ONE = new RegExp(`^(.{1,20}?)\\s*[:：=(\\s-]\\s*((?:${PRE}\\s*)*)(${MONEY})(?:\\s*(?:상당|지원|지급|이내|범위|내|씩|까지|/\\s*(?:월|연|년|인|회|명)|\\([^()]{1,14}\\)))*\\s*[.)]?$`);
const NOT = /국비|도비|시비|군비|구비|지방비|부담|자담|사업비|예산|보조금|융자|소득|재산|보증금|보험료|위반|이하|미만|이상|초과|매출|단가|최초|추가|합계|총|계$|한도|상한|하한|단,|내용|지원금|장려금|축하금|^연|연간?$|1인당?$|신청|차감|최대|원|만$/;
// 받는 돈이 아니라 자격이나 내는 돈을 적은 목록은 그리지 않는다
const ASIDE = /소득|재산|위반|과태료|부담|요금|이용료|입장|수강료|보험료|예산|사업비|기준액|매출|벌금/;
// 이름 끝이 같거나(○○학생, ○○가구) 차례가 있는 말(첫째·둘째, 심한·심하지 않은)일 때만 견줄 수 있는 목록으로 본다
const KIN = /첫|둘|셋|넷|다섯|초등|중학|고등|대학|유치|^초$|^중$|^고$|단독|홑벌이|맞벌이|수도권|단태아|다태아|쌍둥이|심한|심하지|중증|경증|공립|사립|본인|배우자|\d\s*(?:인|세|등급|학년|명|차)/;
const PER = [[/월/, '한 달'], [/연|년/, '1년'], [/학기/, '한 학기'], [/분기/, '석 달'], [/회/, '한 번'], [/시간/, '한 시간']];
const lead = raw => raw.trim()[0];  // 줄머리 기호
function ladder(text) {
  const rows = String(text || '').split(/\r?\n/).filter(l => l.trim()), out = []; let run = [], at = 0;
  const flush = end => {
    if (run.length < 2) { run = []; return; }
    const tail = new Set(run.map(x => x.t.replace(/\s/g, '').slice(-1))), head = strip(rows[at - 1] || ''), near = [rows[at - 1], rows[end]];
    const cut = near.some(l => l && lead(l) === lead(rows[at]) && new RegExp(MONEY).test(l));  // 앞뒤에 못 읽은 짝이 있으면 반쪽 그림이 된다
    if (run.length < 9 && !cut && !ASIDE.test(head) && new Set(run.map(x => x.t)).size === run.length && new Set(run.map(x => x.v)).size > 1 && new Set(run.map(x => x.per)).size === 1 && (tail.size === 1 || run.every(x => KIN.test(x.t)))) out.push({ head, run });
    run = [];
  };
  const seg = l => {
    const m = ONE.exec(strip(l)); if (!m) return null;
    let t = m[1].split(/[:：]/).pop().trim();
    if (t.split('(').length !== t.split(')').length) t = t.replace(/[()]/g, ' ').replace(/\s+/g, ' ');
    t = t.replace(/^\(([^()]*)\)$/, '$1').trim();
    return !t || t.length > 14 || NOT.test(t) || !/[가-힣]/.test(t) || /^\d{2}년/.test(t) ? null : { t, v: won(m[3]), per: m[2].replace(/최대|최고|각각|각|\s/g, ''), max: /최대|최고/.test(m[2]) };
  };
  rows.forEach((raw, i) => {
    const bits = raw.split(/,(?!\d{3})|;|，|、|\s\/\s|\s{3,}/).map(x => x.trim()).filter(Boolean), got = bits.map(seg);
    if (bits.length > 1) { flush(i); at = i; if (got.every(Boolean)) run = got; flush(i + 1); at = i + 1; return; }
    if (got[0]) { if (!run.length) at = i; run.push(got[0]); } else { flush(i); at = i + 1; }
  });
  flush(rows.length);
  return out.slice(0, 3).map(({ head, run: r }) => {
    const per = [/인|명/.test(r[0].per) && '한 사람', PER.find(([re]) => re.test(r[0].per))?.[1], r.some(x => x.max) && '최대'].filter(Boolean).join(', ');
    const name = head.replace(LABEL, '').replace(/\s*[:：]$/, '');
    return { k: 'bars', t: [name.length > 1 && name.length <= 40 && !new RegExp(MONEY).test(name) ? name : '금액 비교', per && `(${per})`].filter(Boolean).join(' '), r: r.map(x => [x.t, x.v]) };
  });
}

/* ---------- 그림 ---------- */
// 색을 몰라도 읽히게 모든 값에 글자를 붙인다. 글은 글자색으로만 쓴다
const kinds = {
  // 크기 견주기. r: [이름, 값, 보일 글, 강조]
  bars({ r }) {
    const top = Math.max(...r.map(x => x[1])), some = r.some(x => x[3]);
    return `<ul class="f-bars">${r.map(([t, v, s, on]) => `<li class="${some && !on ? 'dim' : ''}"><span>${rich(t)}</span><b>${esc(s || krw(v))}</b><i style="width:${Math.max(1.5, v / top * 100).toFixed(1)}%"></i></li>`).join('')}</ul>`;
  },
  // 하나를 나눠 맡기. r: [이름, 값, 보일 글]
  parts({ r }) {
    return `<div class="f-parts" aria-hidden="true">${r.map((x, i) => `<i class="c${i}" style="flex:${x[1]}"></i>`).join('')}</div><ul class="f-key">${r.map(([t, v, s], i) => `<li><i class="c${i}"></i><span>${rich(t)}</span><b>${esc(s || v + '%')}</b></li>`).join('')}</ul>`;
  },
  // 영수증처럼 더하고 빼기. r: [기호, 이름, 값, 강조]
  bill({ r }) { return `<dl class="f-bill">${r.map(([op, t, v, on]) => `<div class="${on ? 'on' : ''}"><dt${op ? ` class="op"><i>${esc(op)}</i>` : '>'}${rich(t)}</dt><dd>${typeof v === 'number' ? krw(v) : esc(v)}</dd></div>`).join('')}</dl>`; },
  // 두 가지 견주기. r: [제목, 설명, 강조]
  vs({ r }) { return `<ul class="f-vs">${r.map(([h, p, on]) => `<li class="${on ? 'on' : ''}"><b>${rich(h)}</b><span>${rich(p)}</span></li>`).join('')}</ul>`; },
  // 열두 달. r: [[달…], 설명]
  year({ r }) {
    const on = new Map(r.flatMap(([m]) => m.map(x => [x, 1]))), now = new Date().getMonth() + 1;
    return `<ol class="f-year" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<li class="${on.has(i + 1) ? 'on' : ''}${i + 1 === now ? ' now' : ''}">${i + 1}</li>`).join('')}</ol>${r.some(x => x[1]) ? `<ul class="f-key">${r.map(([, t, s]) => `<li><span>${rich(t)}</span>${s ? `<b>${esc(s)}</b>` : ''}</li>`).join('')}</ul>` : ''}`;
  },
  // 순서. r: [할 일, 덧붙임]
  steps({ r }) { return `<ol class="f-steps">${r.map(([h, p]) => `<li><b>${rich(h)}</b>${p ? `<span>${rich(p)}</span>` : ''}</li>`).join('')}</ol>`; },
  // 되는 경우와 안 되는 경우
  ox({ o, x, h = ['돼요', '안 돼요'] }) { const side = (c, name, l) => (l?.length ? `<div class="${c}"><b>${ic(c === 'o' ? 'ok' : 'x')}${name}</b><ul>${l.map(t => `<li>${rich(t)}</li>`).join('')}</ul></div>` : ''); return `<div class="f-ox">${side('o', h[0], o)}${side('x', h[1], x)}</div>`; },
  // 가족 관계. r: [왼쪽 이름, [사람…], 강조]
  tree({ r }) { return `<ul class="f-tree">${r.map(([t, who, on]) => `<li class="${on ? 'on' : ''}"><span>${rich(t)}</span><div>${who.map(w => `<b>${esc(w)}</b>`).join('')}</div></li>`).join('')}</ul>`; },
  // 시간 띠. r: [이름, [[길이, 글, 강조]…]]
  time({ r }) { return `<ul class="f-time">${r.map(([t, seg]) => `<li><span>${rich(t)}</span><div>${seg.map(([n, s, on]) => `<i class="${on ? 'on' : ''}" style="flex:${n}">${esc(s)}</i>`).join('')}</div></li>`).join('')}</ul>`; },
  // 표. h: 머리, r: 줄
  table({ h, r }) { return `<table class="f-table${r.some(l => l.slice(1).some(x => String(x).length > 10 && typeof x === 'string')) ? ' txt' : ''}"><thead><tr>${h.map(x => `<th scope="col">${rich(x)}</th>`).join('')}</tr></thead><tbody>${r.map(l => `<tr>${l.map((x, i) => (i ? (typeof x === 'number' ? `<td class="n">${krw(x).replace(/ 원$/, '\u00a0원')}</td>` : `<td>${rich(x)}</td>`) : `<th scope="row">${rich(x)}</th>`)).join('')}</tr>`).join('')}</tbody></table>`; },
  // 소득순으로 선 집들. 가운데가 중위소득
  crowd({ r }) { return `<ol class="f-crowd" aria-hidden="true">${[14, 22, 29, 36, 44, 53, 64, 80, 100].map((h, i) => `<li class="${i === 4 ? 'on' : ''}"><i style="height:${h}px"></i>${ic('home2')}</li>`).join('')}</ol><p class="f-ends"><span>${esc(r[0])}</span><b>${esc(r[1])}</b><span>${esc(r[2])}</span></p>`; },
  calc({ of }) { return `<div class="f-calc" data-calc="${of}">${ask[of]()}<div class="out" aria-live="polite">${answer[of](start[of])}</div></div>`; },
};
// 글과 그림을 차례대로. 문자열은 문단, 나머지는 그림이다
const mix = list => [].concat(list || []).map(x => (typeof x === 'string' ? `<p class="plain">${rich(x)}</p>` : draw([x]))).join('');
const draw = list => (list || []).filter(f => kinds[f.k]).map(f => `<figure class="fig">${f.t ? `<figcaption>${rich(f.t)}</figcaption>` : ''}${kinds[f.k](f)}${f.n ? `<p class="f-note">${rich(f.n)}</p>` : ''}</figure>`).join('');

/* ---------- 어림 계산 ---------- */
// 기준 중위소득(원/월, 1~6인). 보건복지부 2026-07-28 발표
const MID = { 2026: [2564238, 4199292, 5359036, 6494738, 7556719, 8555952], 2027: [2736042, 4480645, 5718091, 6929885, 8063019, 9129201] };
const LINES = [[32, '생계급여'], [40, '의료급여'], [48, '주거급여'], [50, '교육급여·차상위'], [100, '중위소득']];
const start = { ltv: { price: 3e8, value: 2.7e8, rate: 70 }, mid: { size: 4, pay: 3e6, year: Math.min(2027, Math.max(2026, new Date().getFullYear())) } };
const slide = (key, label, min, max, step, v) => `<div class="ask"><label for="c-${key}">${label}</label><output data-of="${key}">${krw(v)}</output><div><button type="button" data-nudge="${key}" data-by="${-step / 10}" aria-label="${krw(step / 10)} 줄이기">−</button><input type="range" id="c-${key}" data-key="${key}" min="${min}" max="${max}" step="${step / 10}" value="${v}" aria-valuetext="${krw(v)}"><button type="button" data-nudge="${key}" data-by="${step / 10}" aria-label="${krw(step / 10)} 늘리기">+</button></div></div>`;
const choose = (key, label, list, v) => `<fieldset class="ask"><legend>${label}</legend><div class="opts">${list.map(([x, t]) => `<label><input type="radio" name="c-${key}" data-key="${key}" value="${x}" ${x === v ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>`;
const ask = {
  ltv: () => slide('price', '계약서에 적는 금액', 5e7, 15e8, 1e7, start.ltv.price) + slide('value', '은행이 보는 집값', 5e7, 15e8, 1e7, start.ltv.value) + choose('rate', '빌려주는 비율(LTV)', [[40, '40%'], [60, '60%'], [70, '70%'], [80, '80%']], start.ltv.rate),
  mid: () => choose('size', '가구원 수', [1, 2, 3, 4, 5, 6].map(n => [n, n + '명']), start.mid.size) + slide('pay', '한 달 소득', 0, 15e6, 1e6, start.mid.pay) + choose('year', '어느 해 기준', [[2026, '2026년'], [2027, '2027년']], start.mid.year),
};
const answer = {
  ltv({ price, value, rate }) {
    const base = Math.min(price, value), loan = Math.floor(base * rate / 100 / 1e4) * 1e4, row = (t, v) => [t + (v === base ? ' **← 이 값으로 계산**' : ''), v, krw(v), v === base];
    return `<div><p class="big">많아야 <b>${krw(loan)}</b></p><p>${price === value ? '' : '둘 가운데 낮은 '}${krw(base)}의 ${rate}%\u2060예요.</p></div>${kinds.bars({ r: price === value ? [['두 금액이 같아요', price, krw(price), 1]] : [row('계약서 금액', price), row('은행이 보는 집값', value)] })}
      <p class="sub">집값 ${krw(price)}은 이렇게 채워요</p>${kinds.parts({ r: [['빌리는 돈', loan, krw(loan)], ['있어야 하는 내 돈', price - loan, krw(price - loan)]] })}`;
  },
  mid({ size, pay, year }) {
    const m = MID[year][size - 1], p = pay / m * 100, show = p < 10 ? Math.round(p * 10) / 10 : Math.round(p);
    return `<div><p class="big">기준 중위소득의 <b>${num(show)}%</b></p><p>${year}년 ${size}인 가구의 기준 중위소득은 한 달 <b>${krw(m)}</b>이에요.</p></div>
      <div class="f-scale" aria-hidden="true"><i style="width:${Math.min(100, p / 1.5).toFixed(1)}%"></i>${[32, 50, 100].map(x => `<s style="left:${x / 1.5}%"><em>${x}%</em></s>`).join('')}</div>
      <ul class="f-key fits">${LINES.map(([x, t]) => { const v = Math.floor(m * x / 100), fit = pay <= v; return `<li class="${fit ? 'in' : ''}">${ic(fit ? 'ok' : 'x')}<span>${t} ${x}%<small>${krw(v)} 이하</small></span><b>${fit ? '들어요' : '넘어요'}</b></li>`; }).join('')}</ul>`;
  },
};
// 계산 그림 안의 막대와 단추
function tune(e) {
  const nudge = e.type === 'click' && e.target.closest?.('[data-nudge]'), el = nudge ? nudge.parentNode.querySelector('input') : e.target.closest?.('[data-key]');
  const box = el?.closest('[data-calc]'); if (!box) return;
  if (nudge) el.value = Number(el.value) + Number(nudge.dataset.by);
  const v = { ...start[box.dataset.calc] };
  box.querySelectorAll('input[type=range],input:checked').forEach(i => { v[i.dataset.key] = Number(i.value); });
  box.querySelectorAll('input[type=range]').forEach(i => { const s = krw(Number(i.value)); i.setAttribute('aria-valuetext', s); box.querySelector(`[data-of="${i.dataset.key}"]`).textContent = s; });
  box.querySelector('.out').innerHTML = answer[box.dataset.calc](v);
}

/* ---------- 한눈에 보기 ---------- */
const KIND = { 현금: '현금', 현물: '물건', 이용권: '이용권', '현금(감면)': '요금·세금 깎아 주기', '현금(융자)': '빌리는 돈', '현금(장학금)': '장학금', '현금(보험)': '보험', '서비스(의료)': '치료·검진', 의료지원: '치료·검진', '서비스(돌봄)': '돌봄', '서비스(일자리)': '일자리 도움', '기타(교육)': '교육', '기타(상담)': '상담', '상담/법률지원': '상담·법률 도움', 기술지원: '기술 도움', 시설이용: '시설 이용', '문화/여가지원': '문화·여가', 민원: '민원 처리', '봉사/기부': '봉사·기부' };
const chips = list => (list.filter(Boolean).length ? `<p class="chips">${[...new Set(list.filter(Boolean))].map(x => `<i>${esc(x)}</i>`).join('')}</p>` : '');
const para = (l, i) => `<p class="${i ? '' : l.replace(/<[^>]+>/g, '').length > 45 ? 'main long' : 'main'}">${l}</p>`;
function when(due, quiet) {
  const t = String(due || '').trim(), all = spans(t), now = today();
  if (/^(?:상시\s?신청|상시|연중|수시|수시\s?신청)$/.test(t)) return { html: para('언제든지 신청할 수 있어요.', 0), whole: true, any: true };
  if (!t || t === '접수기관 별 상이') return { html: para('신청 기간은 받는 곳마다 달라요.', 0), whole: true };
  if (/신청\s?(?:불필요|불요)|신청\s?절차[가는]?\s?없|신청하지\s?않/.test(t) && t.length < 30) return { html: para('따로 신청하지 않아도 돼요.', 0), whole: true, free: true };
  const rest = linesOf(t), text = rest.join('').length <= 140 ? rest.map(l => `<p>${esc(l)}</p>`).join('') : `<p>${esc(short(rest[0], 90))}</p>`, whole = rest.join('').length <= 140;
  if (all.length) {
    const s = all.find(x => x.from <= now && now <= x.to) || all.filter(x => x.from > now).sort((a, b) => a.from - b.from)[0] || all.sort((a, b) => b.to - a.to)[0];
    const state = now < s.from ? 'soon' : now > s.to ? 'done' : 'on', left = Math.round((s.to - now) / DAY), ahead = Math.round((s.from - now) / DAY);
    const note = { on: left ? (left <= 60 ? `${num(left)}일 남았어요` : '') : '오늘까지예요', soon: `${num(ahead)}일 뒤 시작해요`, done: '다음 신청은 담당 기관에 물어보세요' }[state];
    const at = Math.min(100, Math.max(0, (now - s.from) / Math.max(DAY, s.to - s.from) * 100)), year = s.from.getFullYear() !== s.to.getFullYear();
    const bare = quiet || all.length === 1 && t.replace(/[\d\s.\-/~∼～〜:()년월일시화수목금토]/g, '').length < 2;  // 날짜뿐인 글은 그림이 대신한다
    return { state, whole, html: `<p class="main"><b class="stat ${state}">${{ on: '지금이 신청 기간이에요', soon: '아직 시작 전이에요', done: '신청 기간이 지났어요' }[state]}</b>${note ? ` <span>${note}</span>` : ''}</p>
      <div class="f-span ${state}" aria-hidden="true"><i style="width:${at.toFixed(1)}%"></i>${state === 'on' ? `<s style="left:${at.toFixed(1)}%"></s>` : ''}</div><p class="f-ends"><span>${dayText(s.from, year || undefined)}</span><span>${dayText(s.to, year || undefined)}</span></p>${bare ? '' : text}` };
  }
  const months = monthsOf(t);
  return { whole, html: text.replace('<p>', '<p class="main">') + (months.length ? kinds.year({ r: [[months]] }) : '') };
}
const methods = how => { const l = String(how || '').split('||').map(x => x.trim()); return { gov: l.some(x => /정부24/.test(x)), net: l.some(x => /온라인/.test(x) && !/정부24/.test(x)), walk: l.includes('방문신청'), free: l.includes('신청불필요') }; };
function ways({ gov, net, walk, free }, where) {
  const site = gov && net ? '정부24나 다른 누리집에서' : gov ? '정부24에서' : net ? '인터넷으로' : '', go = walk ? `${where ? '' : '담당 기관에 '}찾아가서 신청해요.` : '';
  if (site) return site + (go ? ' 하거나, ' + go : ' 신청해요.');
  return go || (free ? '따로 신청하지 않아도 돼요.' : '신청 방법은 담당 기관에 물어보세요.');
}
const tels = tel => phones(esc([...new Set(String(tel).split(/,\s*/))].join(', '))).replace(/(^|\s)(1\d{2,3}|0\d{8,10})(?=\s*(?:,|$))/g, '$1<a href="tel:$2">$2</a>');  // 129, 1350처럼 짧은 번호나 붙여 쓴 번호도 누르면 걸리게. 똑같은 번호가 두 번 적힌 곳은 한 번만 쓴다
const item = (icon, h, inner) => `<li><span class="pin">${pic(icon, 26)}</span><div><h3>${h}</h3>${inner}</div></li>`;
const jump = (key, label) => `<button type="button" class="jump" data-jump="${key}">${label}${ic('down')}</button>`;
/* r: 목록의 짧은 자료, d: 상세 자료, age: 믿을 만한 나이 글, e: 손으로 쓴 쉬운 설명(없으면 원문에서 뽑는다)
   e의 who, what, when, how에는 글과 그림을 섞어 적고, due에는 신청 기한을 적는다. whole에는 그림에 원문이 통째로 들어간 칸을 적어, 아래에서 되풀이하지 않게 한다 */
function flow(r, d, { age = '', apply = '', e = null } = {}) {
  const by = methods(d.how), idle = by.free && !by.gov && !by.net && !by.walk, who = gist(d.target), what = gist(d.content, true), figs = (r.kind || []).includes('현금(감면)') ? [] : ladder(d.content);
  let at = when(e?.due ?? d.due, e?.due);  // 정부24에 적힌 기한이 지난해 것이면 쉬운 설명에 적은 기한(due)을 쓴다
  if (idle && (at.any || at.free)) at = { whole: true, html: para('신청 기간이 따로 없어요.', 0) };
  else if (at.free && !idle) at = { whole: true, html: para(esc(d.due), 0) };  // 기한과 방법이 서로 다르게 적힌 글은 원문대로
  const say = list => { let i = 0; return [].concat(list).map(x => (typeof x === 'string' ? para(rich(x), i++) : draw([x]))).join(''); };
  const auto = {
    who: chips([r.sido && [r.sido, r.sgg].filter(Boolean).join(' '), age]) + who.lines.map((l, i) => para(esc(plain(l)), i)).join('') + (who.whole ? '' : jump('target', '조건 모두 보기')),
    what: chips((r.kind || []).map(k => KIND[k])) + (figs.length && !what.whole ? '' : what.lines.map((l, i) => para(loud(esc(plain(l))), i)).join('')) + draw(figs) + (what.whole ? '' : jump('content', '내용 모두 보기')),
    when: at.html, how: para(esc(ways(by, d.where)), 0),
  };
  const put = k => (e?.[k] ? say(e[k]) : auto[k]);
  const tail = (d.where && !e?.how ? `<p>신청하는 곳: ${phones(esc(d.where))}</p>` : '') + apply + (d.tel ? `<p>문의: ${tels(d.tel)}</p>` : '');
  return { html: `<ol class="flow">${item('person', '누가', put('who'))}${item('gift', '무엇을', put('what'))}${item('calendar', '언제', put('when') + (e?.when && at.state ? at.html : ''))}${item('form', '어떻게', put('how') + tail)}</ol>`,
    whole: e ? {} : { target: who.whole, content: what.whole && !figs.length, due: at.whole, how: true } };
}

/* ---------- 원문이 바뀌었는지 ---------- */
// 쉬운 설명을 쓸 때의 원문과 같은지 견준다. tests/test_easy.py의 sign()과 같은 셈이다
function sign(d) {
  let h = 2166136261;
  for (const c of [d.target, d.criteria, d.content, d.due].map(x => String(x || '')).join('|').replace(/\s+/g, '')) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/* ---------- 어려운 말 ---------- */
// 글에서 어려운 말을 찾아 누를 수 있게 바꾼다. 한 덩어리(칸)에서 같은 말은 처음 한 번만 바꾼다
let finder = null, keys = [], other = {};
function learn(words) {
  other = Object.fromEntries(words.filter(w => w.no).map(w => [w.id, new RegExp(w.no)]));  // 앞뒤에 이런 글이 있으면 다른 뜻이다(정액검사, 병역 면제)
  keys = words.flatMap(w => w.f.map(f => [f, w.id])).sort((a, b) => b[0].length - a[0].length);
  const body = keys.map(([f]) => `(${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s?').replace(/·/g, '\u2060?·\u2060?').replace(/#/g, '\\d+')})`).join('|');  // 표기의 빈칸은 붙여 쓴 것도, #은 숫자를 뜻한다
  try { finder = new RegExp(`(?<![가-힣A-Za-z])(?:${body})`, 'g'); } catch { finder = new RegExp(body, 'g'); }  // 앞 글자를 볼 줄 모르는 예전 브라우저
}
const PARTS = '.say,.text,.flow>li>div,.facts dd,.lines,.points,.plain,.next', NEVER = 'a,button,h3,summary,.chips,.fig,.f-ends,.stat';
function mark(root, skip = '') {
  if (!finder || !root) return;
  for (const box of root.querySelectorAll(PARTS)) {
    const seen = new Set([skip]), walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, n => (n.parentElement.closest(NEVER) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)), nodes = [];
    while (walk.nextNode()) nodes.push(walk.currentNode);
    for (const n of nodes) {
      const s = n.nodeValue, out = []; let from = 0;
      for (const m of s.matchAll(finder)) {
        const id = keys[m.slice(1).findIndex(x => x !== undefined)][1];
        if (seen.has(id) || other[id]?.test(s.slice(Math.max(0, m.index - 30), m.index + m[0].length + 20))) continue;
        seen.add(id);
        const a = document.createElement('a');
        a.href = '#w-' + id; a.className = 'word'; a.textContent = m[0]; a.setAttribute('aria-haspopup', 'dialog');
        out.push(s.slice(from, m.index), a); from = m.index + m[0].length;
      }
      if (from) n.replaceWith(...out, s.slice(from));
    }
  }
}
return { esc, num, ic, pic, phones, rich, krw, won, spans, monthsOf, ladder, gist, draw, mix, flow, sign, learn, mark, tune };
})();

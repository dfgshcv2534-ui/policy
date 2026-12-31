{
const $ = id => document.getElementById(id);
const { esc, num, ic, pic, phones, rich, mix, draw, flow, sign, learn, mark, tune } = window.Easy;  // 그림과 글자 다루기는 easy.js
const norm = s => String(s ?? '').toLowerCase().replace(/[\s·‧ㆍ・]+/g, '');
const safeUrl = u => (/^https?:\/\//.test(u || '') ? u : '');
const PAGE = 40, SHARDS = 64, COPY_MAX = 500;
const TITLES = { index: '어떤 정책을 찾으세요?', press: '정책 발표', services: '혜택·지원 제도', agenda: '국정과제', saved: '보관함', words: '어려운 말 풀이' };
const NAME = { press: '발표', services: '혜택', agenda: '국정과제' };
const PREFIX = { press: 'p', services: 's', agenda: 't' };

const MAJOR = { plan: '대책·계획', law: '법령 개정' };
const FACE = { press: 'news', services: 'gift', agenda: 'flag' };  // 분야를 모를 때 쓰는 아이콘
const SHORT = { housing: '주거', jobs: '일자리', welfare: '복지', health: '의료', education: '교육', economy: '경제·세금', business: '기업', tech: '과학·IT', climate: '환경', agri: '농수산', safety: '안전', culture: '문화', security: '외교·안보', admin: '행정' };
const SAMPLES = ['청년 월세', '전세사기', '육아휴직', '장학금', '소상공인', '난임'];
const WHO = ['청년', '임신·출산', '영유아·아동', '청소년·학생', '어르신', '장애인', '저소득', '한부모·조손', '다자녀', '1인가구', '무주택', '구직자', '근로자', '소상공인·기업', '농어업인', '국가유공자', '다문화·북한이탈', '환자', '전입', '법인·단체'];
const LAYERS = ['services', 'press', 'agenda'];
const WIDE = matchMedia('(min-width:1000px)');  // 옆 칸이 보이는 폭(style.css와 같은 값)

const state = { view: 'index', q: '', topic: '', org: '', major: '', group: '', sido: '', sgg: '', nation: true, who: '', kind: '', sort: 'views', shown: PAGE };
const db = { meta: null, agenda: null, press: [], services: null, words: [], easy: new Map() };
const failed = {}, months = { all: [], loaded: new Set(), major: null };
const deep = { key: '', rows: [], at: 0, total: 0, busy: false, failed: false };  // 지난 달까지 모두 찾은 결과
let topicLabel = {}, saved = [], inApp = false;

/* ---------- 저장(이 기기에만) ---------- */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const isSaved = (layer, id) => saved.some(x => x.layer === layer && x.id === String(id));
function toggleSave(layer, row) {
  const id = String(row.id);
  saved = isSaved(layer, id) ? saved.filter(x => !(x.layer === layer && x.id === id)) : [{ layer, id, row: slim(layer, row) }, ...saved];
  if (!store.set('policy.saved', saved)) toast('이 브라우저에서는 보관함이 창을 닫으면 사라져요.');
}
// 자료가 나중에 사라져도 보관함에서 볼 수 있게 짧은 사본을 둔다
const slim = (layer, r) => layer === 'press' ? { id: r.id, date: r.date, org: r.org, with: r.with, title: r.title, topic: r.topic, major: r.major }
  : layer === 'services' ? { id: r.id, name: r.name, sum: r.sum, org: r.org, topic: r.topic, kind: r.kind, due: r.due, who: r.who, seq: r.seq }
  : { id: r.id, no: r.no, title: r.title, org: r.org, topic: r.topic, strategy: r.strategy, goal: r.goal, url: r.url };

/* ---------- 자료 받기 ---------- */
const cache = {};
function load(path) {
  return cache[path] ??= fetch((path.startsWith('easy/') ? '' : 'data/') + path).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .catch(e => { delete cache[path]; throw e; });
}
const prep = {
  press: r => { r._n = norm(r.title + r.org + (r.with || []).join('') + (r.sum || '')); r._t = norm(r.title); return r; },
  services: r => { r._n = norm([r.name, r.org, r.sum, ...(r.who || []), ...(r.kind || [])].join('')); r._t = norm(r.name); return r; },
  agenda: r => { r._n = norm([r.no, r.title, r.org.join(''), r.strategy, r.goal, r.heads.join('')].join('')); r._t = norm(r.title); return r; },
};
async function loadMonth(m) {
  if (!m || months.loaded.has(m)) return;
  const rows = await load(`press/${m}.json`);
  months.loaded.add(m);
  const have = new Set(db.press.map(r => r.id));
  db.press = db.press.concat(rows.filter(r => !have.has(r.id)).map(prep.press)).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}
async function loadMajor() {
  if (!months.major) months.major = (await load('press/major.json')).map(prep.press);
  return months.major;
}
// 지난 달 파일을 하나씩 받아 맞는 것만 남긴다. 조건이 바뀌면 그만둔다
const deepKey = () => JSON.stringify([tokens(), state.topic, state.org]);
async function deepSearch() {
  const key = deepKey(), rest = months.all.filter(m => !months.loaded.has(m));
  Object.assign(deep, { key, rows: [], at: 0, total: rest.length, busy: true, failed: false });
  render();
  for (const m of rest) {
    try {
      const r = await fetch(`data/press/${m}.json`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const rows = await r.json();
      if (deep.key !== key || deepKey() !== key) return;
      deep.rows.push(...pressMatch(rows.map(prep.press)));
      deep.at++;
    } catch { if (deep.key === key) { Object.assign(deep, { key: '', busy: false }); toast('지난 발표를 불러오지 못했어요. 다시 눌러 주세요.'); render(); } return; }
    if (deep.at === rest.length) deep.busy = false;
    render();
  }
}
const guard = (name, p) => p.catch(() => { failed[name] = true; }).then(render);
// 손으로 쓴 풀이. 못 받아도 원문은 그대로 볼 수 있다
const easy = () => Promise.all([load('easy/words.json').then(rows => { if (!db.words.length) { db.words = rows.map(w => ({ ...w, plain: w.s.replaceAll('**', '') })); learn(rows); if ($('sheet').open) mark($('sheetBody')); } }), load('easy/services.json').then(rows => { if (!db.easy.size) db.easy = new Map(rows.map(e => [e.id, e])); })]).catch(() => {});

async function start(kept) {
  if (kept?.state) {  // 새 판으로 바뀌기 전에 보던 곳을 이어서 보여준다
    Object.assign(state, kept.state);
    if (!/^#[pstw]-/.test(location.hash)) try { history.replaceState(null, '', '#' + hashOf(state.view)); } catch { /* 처음 화면부터 */ }
  }
  saved = store.get('policy.saved', []).filter(x => x && PREFIX[x.layer] && x.row);
  Object.assign(state, store.get('policy.region', {}));
  $('q').value = state.q;
  if (history.state?.word) try { history.replaceState(null, ''); } catch { /* 새로 고치면 풀이 창은 닫힌 채로 시작한다 */ }
  route();
  try { db.meta = await load('meta.json'); } catch {
    failed.meta = true;
    $('main').innerHTML = blank('empty', '자료를 불러오지 못했어요.', '인터넷 연결을 확인하고 새로 고쳐 주세요.');
    return;
  }
  topicLabel = Object.fromEntries(db.meta.topics.map(t => [t.key, t.label]));
  if (!Object.hasOwn(topicLabel, state.topic)) state.topic = '';
  months.all = db.meta.sources.press?.months || [];
  render();
  guard('agenda', load('agenda.json').then(d => { db.agenda = d; d.tasks.forEach(prep.agenda); }));
  guard('press', loadMonth(months.all[0]).then(() => loadMonth(months.all[1])));
  guard('major', loadMajor());
  guard('services', load('services.json').then(rows => { db.services = rows.map(prep.services); }));
  easy().then(render);
}

/* ---------- 거르기 ---------- */
const tokens = () => state.q.trim().split(/\s+/).map(norm).filter(Boolean);
const base = r => (!state.topic || r.topic?.includes(state.topic));
function byQuery(rows) {
  const t = tokens();
  return t.length ? rows.filter(r => t.every(x => r._n.includes(x))) : rows;
}
// 검색어가 제목에 있는 것을 먼저 보여준다
function rank(rows) {
  const t = tokens();
  if (!t.length) return rows;
  const s = r => (t.every(x => r._t.includes(x)) ? 0 : 1);
  return [...rows].map((r, i) => [s(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
const pressPool = () => (state.major && months.major ? months.major : db.press);
const pressMatch = rows => byQuery(rows.filter(base)).filter(r => !state.org || r.org === state.org || r.with?.includes(state.org));
const get = {
  press: () => {
    const rows = pressMatch(pressPool());
    if (state.major) return rows.filter(r => (state.major === 'all' ? r.major : r.major === state.major));
    if (deep.key !== deepKey() || !deep.rows.length) return rows;
    const have = new Set(rows.map(r => r.id));
    return rows.concat(deep.rows.filter(r => !have.has(r.id)));
  },
  services: () => {
    const rows = byQuery((db.services || []).filter(base)).filter(r => {
      if (state.kind && !r.kind.includes(state.kind)) return false;
      if (state.who && !r.who.includes(state.who)) return false;
      if (!state.sido) return true;
      const national = !r.sido && !r.local;
      if (state.sido === '전국') return national;
      if (national) return state.nation;
      return r.sido === state.sido && (!state.sgg || !r.sgg || r.sgg === state.sgg);
    });
    const near = r => (!state.sido || !r.sido ? 2 : state.sgg && r.sgg !== state.sgg ? 1 : 0);  // 고른 지역 → 그 시도 → 전국 순
    const by = state.sort === 'reg' ? (a, b) => b.reg.localeCompare(a.reg) || b.views - a.views : (a, b) => b.views - a.views;
    rows.sort((a, b) => near(a) - near(b) || by(a, b));
    return rank(rows);
  },
  agenda: () => byQuery((db.agenda?.tasks || []).filter(base)),
  group: () => {  // 정부가 대상별로 뽑아 둔 과제
    const t = tokens(), g = db.agenda?.groups.find(x => x.name === state.group);
    return (g?.cards || []).filter(c => t.every(x => norm(c.title + c.org.join('') + c.items.join('')).includes(x)));
  },
  words: () => { const t = tokens(); return db.words.filter(w => t.every(x => norm([w.t, w.plain, ...w.f].join(' ')).includes(x))); },
  saved: () => saved.filter(x => (!state.topic || x.row.topic?.includes(state.topic)) && tokens().every(t => norm(JSON.stringify(x.row)).includes(t))),
};
const filtering = () => Boolean(state.q.trim() || state.topic);

/* ---------- 그리기 ---------- */
const face = (r, layer, size = 20) => pic(topicLabel[r.topic?.[0]] ? r.topic[0] : FACE[layer], size);
const topics = r => (r.topic || []).map(t => topicLabel[t]).filter(Boolean).join(', ');
const views = n => (n >= 10000 ? `조회 ${num(Math.round(n / 1000) / 10)}만` : `조회 ${num(n)}`);
const row = {
  press: (r, withDate) => `<a class="row" href="#p-${esc(r.id)}"><span class="by">${face(r, 'press')}${r.major ? `<b class="tag ${r.major === 'law' ? 'law' : ''}">${MAJOR[r.major] || MAJOR.plan}</b>` : ''}<em>${esc(r.org)}${r.with?.length ? ` 외 ${r.with.length}곳` : ''}</em>${withDate ? `<span class="keep">${day(r.date)}</span>` : ''}<span>${esc(topics(r))}</span></span>
    <strong>${esc(r.title)}</strong>${r.sum ? `<span class="sum">${esc(r.sum)}</span>` : ''}</a>`,
  services: r => `<a class="row" href="#s-${esc(r.id)}"><span class="by">${face(r, 'services')}<em>${esc(r.org)}</em>${r.views ? `<span class="keep">${views(r.views)}</span>` : ''}</span>
    <strong>${esc(r.name)}</strong>${r.sum ? `<span class="sum">${esc(r.sum)}</span>` : ''}<span class="tags">${db.easy.has(r.id) ? `<i class="easy">${pic('idea', 16)}쉬운 설명</i>` : ''}${[...(r.kind || []), r.due].filter(Boolean).map(x => `<i>${esc(x)}</i>`).join('')}</span></a>`,
  words: w => `<a class="row term" href="#w-${esc(w.id)}"><strong>${esc(w.t)}</strong><span class="sum">${esc(w.plain)}</span></a>`,
  agenda: r => `<a class="row task" href="#t-${esc(r.id)}"><b class="no">${esc(r.no ?? r.id)}</b><span><strong>${esc(r.title)}</strong><span class="org">${esc([].concat(r.org).join(', '))}</span></span></a>`,
  top: (r, i) => `<a class="row task rank" href="#s-${esc(r.id)}"><b class="no">${i + 1}</b><span><strong>${esc(r.name)}</strong><span class="org">${esc(r.org)} · ${views(r.views)}</span></span></a>`,
};
const WEEK = '일월화수목금토';
const parts = iso => iso.split('-').map(Number);
function day(iso) { const [y, m, d] = parts(iso); return y === new Date().getFullYear() ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`; }
function weekday(iso) { const [y, m, d] = parts(iso); return WEEK[new Date(y, m - 1, d).getDay()] + '요일'; }
const isToday = iso => { const [y, m, d] = parts(iso), t = new Date(); return y === t.getFullYear() && m === t.getMonth() + 1 && d === t.getDate(); };
const more = (total, shown) => (total > shown ? `<button class="more" data-act="more">${num(Math.min(PAGE, total - shown))}건 더 보기 <span>남은 ${num(total - shown)}건</span></button>` : '');
const box = rows => `<div class="box">${rows}</div>`;
const blank = (icon, title, text = '', button = '') => `<div class="empty">${pic(icon, 72)}<b>${title}</b>${text ? `<p>${text}</p>` : ''}${button}</div>`;
const none = (text = '낱말을 줄이거나 조건을 지워 보세요.', button = '<button class="pill" data-act="reset">조건 지우기</button>') => blank('empty', state.q.trim() ? `‘${esc(state.q.trim())}’에 맞는 정책이 없어요.` : '조건에 맞는 정책이 없어요.', text, button);
const bones = (n, label) => `<div class="wait" role="status"><span class="sr">${label}</span>${'<i></i>'.repeat(n)}</div>`;
const wait = layer => (failed[layer] ? blank('empty', `${NAME[layer]} 자료를 불러오지 못했어요.`, '잠시 뒤 새로 고쳐 주세요.') : bones(4, `${NAME[layer]} 자료를 불러오는 중이에요.`));
const ready = { press: () => months.loaded.size > 0, services: () => db.services !== null, agenda: () => db.agenda !== null };

// 찾는 말이 어려운 말이면 풀이를 먼저 보여준다
function meaning() {
  const q = norm(state.q), w = q && db.words.find(w => [w.t, ...w.f].some(x => norm(x) === q));
  return w ? `<a class="today hint" href="#w-${esc(w.id)}">${pic('words', 48)}<span class="when">무슨 말이에요?</span><strong>${esc(w.t)}</strong><span class="kinds">${esc(w.plain)}</span>${ic('right')}</a>` : '';
}
// 홈에서는 가장 최근 발표를, 찾는 중에는 세 가지가 몇 건씩인지를 검색창 가까이에 둔다
function board() {
  if (state.view === 'services') return meaning();
  if (state.view !== 'index') return '';
  if (filtering()) return meaning() + `<div class="stats">${LAYERS.map(k => { const n = ready[k]() ? get[k]().length : -1; return `<button data-go="${k}" ${n ? '' : 'disabled'}><span>${NAME[k]}${ic('right')}</span><b>${n < 0 ? '…' : num(n)}</b></button>`; }).join('')}</div>`;
  const d = db.press[0]?.date;
  if (!d) return failed.press ? '' : '<div class="today wait"><i></i></div>';
  const list = db.press.filter(r => r.date === d), n = k => list.filter(r => r.major === k).length, kinds = [n('plan') && `대책·계획 ${n('plan')}건`, n('law') && `법령 개정 ${n('law')}건`].filter(Boolean);
  return `<button class="today" data-go="press">${pic('news', 48)}<span class="when">${isToday(d) ? '오늘, ' : ''}${day(d)} ${weekday(d)}</span><strong>부처 발표 <b>${num(list.length)}건</b></strong><span class="kinds">${kinds.length ? kinds.join(', ') : '새 대책·법령은 없어요'}</span>${ic('right')}</button>`;
}

function options(list, value, first) {
  return `<option value="">${first}</option>` + list.map(([v, n]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(v)}${n && v !== value ? ` <span>${num(n)}</span>` : ''}</option>`).join('');
}
function tally(rows, pick) {
  const m = new Map();
  for (const r of rows) for (const v of [].concat(pick(r) ?? [])) if (v) m.set(v, (m.get(v) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}
// 대상은 건수가 아니라 사람이 찾기 쉬운 순서(WHO)로 늘어놓는다
const byWho = rows => { const at = w => (WHO.includes(w) ? WHO.indexOf(w) : WHO.length); return tally(rows, r => r.who).sort((a, b) => at(a[0]) - at(b[0])); };
const SIDO = ['서울', '경기', '인천', '부산', '대구', '전남광주', '대전', '울산', '세종', '강원', '충북', '충남', '전북', '경북', '경남', '제주'];
const sel = (id, label, body, on) => `<span class="pick${on ? ' on' : ''}"><select id="${id}" aria-label="${label}">${body}</select>${ic('down')}</span>`;
const pick = (list, value) => list.map(([k, t]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${t}</option>`).join('');
function filters() {
  const v = state.view;
  if (v === 'words' || (v === 'index' && state.topic && !state.q.trim())) return '';  // 분야 이름은 제목에 있다
  if (v === 'index' && !filtering()) return SAMPLES.map(q => `<button class="pill" data-q="${q}">${q}</button>`).join('');
  const undo = ['topic', 'org', 'major', 'group', 'sido', 'who', 'kind'].some(k => state[k]) ? `<button class="pill undo" data-act="reset" aria-label="조건 모두 지우기">${ic('undo')}</button>` : '';
  const topic = sel('fTopic', '분야', `<option value="">모든 분야</option>` + db.meta.topics.map(t => `<option value="${t.key}" ${t.key === state.topic ? 'selected' : ''}>${esc(t.label)}</option>`).join(''), state.topic);
  if (v === 'press') return undo + topic + sel('fOrg', '부처', options(tally(pressPool(), r => [r.org, ...(r.with || [])]), state.org, '모든 부처'), state.org)
    + sel('fMajor', '종류', pick([['', '모든 발표'], ['all', '대책·법령만'], ['plan', '대책·계획만'], ['law', '법령 개정만']], state.major), state.major);
  if (v === 'services') {
    const rows = db.services || [];
    const sgg = state.sido && state.sido !== '전국' ? tally(rows.filter(r => r.sido === state.sido), r => r.sgg).sort((a, b) => a[0].localeCompare(b[0], 'ko')) : [];
    return undo + sel('fSido', '지역', `<option value="">모든 지역</option><option value="전국" ${state.sido === '전국' ? 'selected' : ''}>전국 공통만</option>` + SIDO.map(s => `<option ${s === state.sido ? 'selected' : ''}>${s}</option>`).join(''), state.sido)
      + (sgg.length ? sel('fSgg', '시·군·구', options(sgg, state.sgg, `${state.sido} 전체`), state.sgg) : '')
      + (state.sido && state.sido !== '전국' ? `<label class="pill"><input type="checkbox" id="fNation" ${state.nation ? 'checked' : ''}>전국 공통 포함</label>` : '')
      + sel('fWho', '대상', options(byWho(rows), state.who, '모든 대상'), state.who) + topic
      + sel('fKind', '지원 형태', options(tally(rows, r => r.kind), state.kind, '모든 지원 형태'), state.kind);
  }
  if (v === 'agenda') return undo + (state.group ? '' : topic) + sel('fGroup', '대상', options((db.agenda?.groups || []).map(g => [g.name, g.cards.length]), state.group, '대상별로 보기'), state.group);
  return undo + topic;
}
// 넓은 화면의 옆 칸. 지금 조건에서 분야마다 몇 건인지 보여주고, 누르면 그 분야만 남긴다
function side() {
  const v = state.view, on = state.topic;
  if (!WIDE.matches || (v === 'agenda' && state.group)) return '';
  const rows = () => (v === 'index' ? LAYERS.flatMap(k => (ready[k]() ? get[k]() : [])) : v === 'saved' ? get.saved().map(x => x.row) : get[v]());
  const now = rows().length;
  state.topic = ''; const all = rows(), n = new Map(tally(all, r => r.topic)); state.topic = on;
  if (on) n.set(on, now);
  const item = (key, icon, label, count) => `<button data-only="${key}" aria-pressed="${key === on}" ${count || key === on ? '' : 'disabled'}>${icon}<span>${label}</span><b>${num(count)}</b></button>`;
  return `<aside class="side"><h2>분야</h2><div class="box">${v === 'index' && !state.q.trim() ? '' : item('', pic('all', 24), '모든 분야', all.length)}${db.meta.topics.map(t => item(t.key, pic(t.key, 24), esc(t.label), n.get(t.key) || 0)).join('')}</div></aside>`;
}
const cols = (list, aside) => `<div class="cols"><div>${list}</div>${aside}</div>`;

const body = {
  index() {
    if (filtering()) {
      const name = [state.q.trim() && `‘${esc(state.q.trim())}’`, state.topic && esc(topicLabel[state.topic])].filter(Boolean).join(' · ');
      if (LAYERS.every(k => ready[k]() && !get[k]().length) && months.all.length > months.loaded.size) return cols(none(`발표는 ${since()} 찾아봤어요.`, '<button class="pill" data-go="press" data-deep="1">지난 발표까지 모두 찾기</button>'), side());
      const blocks = LAYERS.map(k => {
        if (!ready[k]()) return wait(k);
        const rows = k === 'press' ? rank(get[k]()) : get[k](), past = k === 'press' && months.all.length > months.loaded.size;
        if (!rows.length && !past) return '';
        const note = past ? since() : k === 'services' && state.sido ? esc(place()) : '';
        return `<section class="part"><div class="head"><h2>${NAME[k]} <b>${num(rows.length)}건</b></h2>${note ? `<p>${note}</p>` : ''}</div>${box(rows.slice(0, 5).map(r => row[k](r, true)).join('') + (rows.length > 5 ? `<button class="more" data-go="${k}">${NAME[k]} 모두 보기${ic('right')}</button>` : '') + (past && rows.length <= 5 ? `<button class="more" data-go="press" data-deep="1">지난 발표까지 모두 찾기${ic('right')}</button>` : ''))}</section>`;
      }).join('');
      return cols(blocks ? `<p class="sr">${name} 검색 결과</p>${blocks}` : none(), side());
    }
    const c = db.meta.counts, has = db.meta.sources.services?.count, few = WIDE.matches ? 8 : 5, major = (months.major || []).slice(0, few), top = (db.services || []).slice().sort((a, b) => b.views - a.views).slice(0, few);
    const who = byWho(db.services || []);
    const tile = (attr, icon, name, sub) => `<button class="tile" ${attr}>${pic(icon, 40)}<b>${name}</b><span>${sub}</span></button>`;
    const agenda = `<section class="part"><button class="today flat" data-go="agenda">${pic('flag', 48)}<strong>국정과제 ${num(db.agenda?.tasks.length || 123)}개</strong><span class="kinds">국정목표와 추진전략별로 모아 봐요</span>${ic('right')}</button></section>`;
    const part = (icon, title, inner) => `<section class="part"><h2>${pic(icon, 26)}${title}</h2>${inner}</section>`;
    return cols(`<section class="part"><h2 class="sr">분야별로 찾기</h2><div class="tiles">${db.meta.topics.map(t => tile(`data-topic="${t.key}"`, t.key, SHORT[t.key] || esc(t.label), has ? `혜택 ${num(c[t.key]?.services)}` : `발표 ${num(c[t.key]?.press)}`)).join('')}${has ? tile('data-act="near"', 'place', '내 지역', '지역별 혜택') : ''}</div></section>
      ${db.words.length ? `<section class="part"><button class="today flat" data-go="words">${pic('words', 48)}<strong>어려운 말, 그림으로 보기</strong><span class="kinds">중위소득, 소득인정액, LTV 같은 말 ${num(db.words.length)}개</span>${ic('right')}</button></section>` : ''}
      ${part('plan', '새로 나온 대책·법령', `<div class="box brief">${months.major ? major.map(r => row.press(r, true)).join('') || none() : wait('press')}<button class="more" data-go="press" data-major="all">대책·법령 더 보기${ic('right')}</button></div>`)}${has ? '' : agenda}`,
    has ? `<div>${part('people', '대상별 혜택', who.length ? `<div class="box who">${who.map(([w]) => `<button data-go="services" data-who="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : box(wait('services')))}
      ${part('hot', '많이 찾는 혜택', box(db.services ? top.map(row.top).join('') + `<button class="more" data-go="services">혜택 모두 보기${ic('right')}</button>` : wait('services')))}${agenda}</div>` : '');
  },
  press() {
    if (!ready.press()) return wait('press');
    const rows = get.press(), shown = rows.slice(0, state.shown), groups = new Map();
    for (const r of shown) groups.set(r.date, [...(groups.get(r.date) || []), r]);
    const count = Object.fromEntries(tally(rows, r => r.date));
    const next = state.major ? '' : months.all.find(m => !months.loaded.has(m)), narrowed = filtering() || state.org;
    const done = deep.key === deepKey() && !deep.busy, busy = deep.key === deepKey() && deep.busy;
    const find = busy ? `<button class="more" disabled>${deep.total}달 가운데 ${deep.at + 1}번째 달을 찾는 중이에요.</button>` : '<button class="more" data-act="deep">지난 발표까지 모두 찾기</button>';
    const older = !next || shown.length < rows.length ? '' : narrowed ? (done ? '' : find) : `<button class="more" data-act="older" data-month="${next}">${ym(next)} 발표 더 불러오기</button>`;
    return cols(listNote(rows.length, '건', next && !(narrowed && done) ? since() : '') + (rows.length ? [...groups].map(([d, list]) => `<section class="day"><h2>${isToday(d) ? '오늘, ' : ''}${day(d)} <span>${weekday(d)} · ${num(count[d])}건</span></h2>${box(list.map(r => row.press(r)).join(''))}</section>`).join('') + more(rows.length, shown.length) : older ? blank('empty', `${since()} 나온 발표에는 없어요.`) : none()) + older, side());
  },
  services() {
    if (!db.meta.sources.services?.count) return blank('gift', '혜택 자료는 아직 연결 전이에요.', '공공데이터포털 키를 등록하면 정부24의 혜택·지원 제도가 여기에 들어와요.');
    if (!ready.services()) return wait('services');
    const rows = get.services(), sort = sel('fSort', '정렬', pick([['views', '조회 많은 순'], ['reg', '새로 등록된 순']], state.sort), false);
    return cols(listNote(rows.length, '건', '', sort) + (rows.length ? box(rows.slice(0, state.shown).map(r => row.services(r)).join('')) + more(rows.length, state.shown) : none()), side());
  },
  agenda() {
    if (!ready.agenda()) return wait('agenda');
    if (state.group) {
      const cards = get.group();
      return cards.length ? listNote(cards.length, '개', '정부가 대상별로 뽑아 둔 과제') + `<div class="two">${cards.map(c => `<article class="card"><h2>${esc(c.title)}</h2><ul>${c.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p>${esc(c.org.join(', '))}</p></article>`).join('')}</div>` : none();
    }
    const rows = get.agenda(), hit = new Set(rows.map(r => r.id));
    if (!rows.length) return cols(none(), side());
    return cols(listNote(rows.length, '개 과제') + db.agenda.goals.map(g => {
      const inside = g.strategies.map(s => ({ ...s, tasks: db.agenda.tasks.filter(t => t.strategy === s.name && t.goal === g.name && hit.has(t.id)) })).filter(s => s.tasks.length);
      return inside.length ? `<section class="goal"><h2><small>국정목표 ${g.no}</small>${esc(g.name)}</h2>${inside.map(s => `<div class="box"><h3>${esc(s.name)}</h3>${s.tasks.map(row.agenda).join('')}</div>`).join('')}</section>` : '';
    }).join(''), side());
  },
  words() {
    if (!db.words.length) return bones(4, '풀이를 불러오는 중이에요.');
    const rows = get.words();
    return rows.length ? `<div class="groups">${[...new Set(rows.map(w => w.g))].map(g => `<section class="part"><h2>${esc(g)}</h2>${box(rows.filter(w => w.g === g).map(row.words).join(''))}</section>`).join('')}</div>` : blank('empty', `‘${esc(state.q.trim())}’ 풀이는 아직 없어요.`, '', '<button class="pill" data-act="clear">전체 보기</button>');
  },
  saved() {
    if (!saved.length) return blank('saved', '아직 보관한 정책이 없어요.', '정책을 열고 ‘보관’을 누르면 여기에 모여요. 모은 목록은 표로 복사해 한글이나 엑셀에 붙일 수 있어요.', '<a class="pill" href="#services">혜택 둘러보기</a>');
    const rows = get.saved();
    if (!rows.length) return none();
    return cols(listNote(rows.length, '건') + LAYERS.map(k => {
      const list = rows.filter(x => x.layer === k);
      return list.length ? `<section class="part"><div class="head"><h2>${NAME[k]} <b>${num(list.length)}건</b></h2></div>${box(list.map(x => row[k](x.row, true)).join(''))}</section>` : '';
    }).join(''), side());
  },
};
const listNote = (n, unit, note = '', sort = '') => `<div class="head count"><p role="status"><b>${num(n)}${unit}</b>${note ? ` <span>${esc(note)}</span>` : ''}</p><div class="tools">${sort}<button data-act="copy">${ic('copy')}표로 복사</button></div></div>`;
const place = () => state.sido === '전국' ? '전국 공통만' : [state.sido, state.sgg].filter(Boolean).join(' ') + (state.nation ? ', 전국 공통 포함' : '');
const ym = m => `${Number(m.slice(0, 4))}년 ${Number(m.slice(5))}월`;
const since = () => { const m = [...months.loaded].sort()[0]; return m ? ym(m) + '부터' : ''; };

function title() {
  if (state.view !== 'index') return TITLES[state.view];
  return state.topic ? pic(state.topic, 36) + esc(topicLabel[state.topic]) : state.q.trim() ? '검색 결과' : TITLES.index;
}
function lead() {
  const s = db.meta.sources, v = state.view;
  if (v === 'index') return filtering() ? '' : '국정과제, 부처 발표, 혜택·지원 제도를 한곳에 모았어요.';
  if (v === 'press') return s.press?.from ? `${day(s.press.from)}부터 ${day(s.press.to)}까지 부처가 낸 보도자료 ${num(s.press.count)}건이에요.` : '';
  if (v === 'services') return s.services?.count ? `중앙정부와 지자체의 혜택 ${num(s.services.count)}건이에요.` : '정부24의 혜택·지원 제도를 모으는 곳이에요.';
  if (v === 'agenda') return esc(db.agenda?.about);
  if (v === 'words') return '공고문에 자주 나오는 말을 그림으로 풀었어요. 글을 읽다가 점선이 그어진 말을 눌러도 열려요.';
  return '이 기기에만 저장돼요.';
}

// 달라진 곳만 다시 그린다. 자료가 뒤늦게 와도 열어 둔 선택 상자가 닫히지 않는다
const drawn = {};
function put(id, html) { if (drawn[id] === html) return; drawn[id] = html; $(id).innerHTML = html; }
function render() {
  if (!db.meta) return;
  const v = state.view, f = filtering(), focus = document.activeElement?.id, left = $('filters').scrollLeft;
  document.body.dataset.page = v === 'index' ? (f ? 'found' : 'home') : v;
  document.title = (v !== 'index' ? TITLES[v] + ' | ' : state.topic ? topicLabel[state.topic] + ' | ' : '') + '정책 저장소';
  document.querySelectorAll('.tabs a').forEach(a => (a.dataset.view === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const badge = n => (n > 999 ? '999+' : n || '');
  for (const [id, k] of [['nPress', 'press'], ['nServices', 'services'], ['nAgenda', 'agenda']]) put(id, f && ready[k]() ? badge(get[k]().length) : '');
  put('nSaved', badge(saved.length));
  put('title', title());
  put('lead', lead());
  put('filters', filters());
  put('board', board());
  put('main', body[v]());
  $('filters').scrollLeft = left;
  if (focus && document.activeElement?.id !== focus) $(focus)?.focus({ preventScroll: true });
  document.activeElement?.closest?.('#filters .pick')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });  // 방금 고른 상자가 잘리지 않게
  foot();
}
function foot() {
  const s = db.meta.sources, at = x => (x?.at ? `${day(x.at.slice(0, 10))} ${x.at.slice(11, 16)} 기준${x.ok === false ? ', 그 뒤 갱신에 실패해 지난 자료예요' : ''}` : '아직 없음');
  $('sources').innerHTML = `자료: 정책브리핑 보도자료(${at(s.press)}), 정책브리핑 국정과제(${at(s.agenda)})${s.services?.count ? `, ${esc(s.services.via)}(${s.services.note ? esc(s.services.note) : at(s.services)})` : ''}.`;
}

/* ---------- 상세 ---------- */
const shardOf = id => { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 1000003; return h % SHARDS; };
const dl = pairs => { const p = pairs.filter(x => x[1]); return p.length ? `<dl class="facts">${p.map(([k, v]) => `<dt>${k}</dt><dd>${phones(esc(v))}</dd>`).join('')}</dl>` : ''; };
// 정부24 글은 줄머리 기호(○ - ㆍ ※ 1. 가.)가 제각각이다. 낱말은 그대로 두고 기호 모양과 들여쓰기만 맞춘다
const MARKS = [['a', /^(?:[○ㅇ❍◦●◎◯⚪■□▣◆◇▶▷►▸▹‣➤⦁•\ue000-\uf8ff]\s*|[oO]\s+)/], ['b', /^[-–—−⁃‐\u00ad](?:\s+|(?=\D))/], ['c', /^[ㆍ·∙‧․⋅・･▪]\s*/],
  ['1.', /^\d{1,2}\.(?=\s*[^\d\s])\s*/], ['1)', /^\(?\d{1,2}\)\s*/], ['①', /^[①-⑳]\s*/], ['가.', /^[가나다라마바사아자차카타파하]\.\s*/], ['가)', /^\(?[가나다라마바사아자차카타파하]\)\s*/], ['note', /^[※*＊☞]+\s*/]];
function lines(text) {
  const seen = []; let depth = 0, gap = false, inside = false;
  return String(text).split(/\r?\n/).map(raw => {
    const l = raw.trim();
    if (!l) { gap = true; inside = false; return ''; }
    const [kind, re] = MARKS.find(([, re]) => re.test(l)) || [], mark = re ? re.exec(l)[0] : '', rest = l.slice(mark.length), cls = [gap ? 'gap' : ''];
    gap = false;
    if (!rest) return `<p>${esc(l)}</p>`;
    if (kind === 'note') return `<p class="note gap">${esc(l)}</p>`;
    if (kind) { if (!seen.includes(kind)) seen.push(kind); depth = Math.min(2, seen.indexOf(kind)); inside = true; cls.push('li', 'd' + depth, /^[a-c]$/.test(kind) ? '' : 'no'); }
    else if (inside && /^\s/.test(raw)) cls.push('li', 'on', 'd' + depth);  // 앞줄에 이어지는 말
    else inside = false;
    return `<p class="${cls.filter(Boolean).join(' ')}">${cls.includes('no') ? `<b>${esc(mark.trim())}</b>` : ''}${esc(kind ? rest : l)}</p>`;
  }).join('');
}
const block = (h, t, key = '') => (t?.trim() ? `<h3 ${key ? `data-part="${key}" tabindex="-1"` : ''}>${h}</h3><div class="text">${lines(t)}</div>` : '');
const keepLabel = on => ic(on ? 'saved2' : 'saved') + '보관';
function sheet(layer, r, inner, url, urlLabel) {
  const on = isSaved(layer, r.id), link = safeUrl(url);
  $('sheetBody').innerHTML = `<div class="top"><span>${face(r, layer, 24)}${NAME[layer]} · ${esc(topics(r))}</span><button data-act="close" aria-label="닫기">${ic('x')}</button></div>
    <div class="body"><h2 id="sheetTitle">${esc(r.title || r.name)}</h2>${inner}</div>
    <div class="act"><button data-act="save" data-layer="${layer}" data-id="${esc(r.id)}" aria-pressed="${on}">${keepLabel(on)}</button>
    ${link ? `<button data-act="link" data-url="${esc(link)}" aria-label="원문 주소 복사">${ic('link')}복사</button><a class="go" href="${esc(link)}" target="_blank" rel="noopener">${urlLabel}${ic('out')}</a>` : ''}</div>`;
  $('sheet').dataset.layer = layer;
  mark($('sheetBody'));
  if (!$('sheet').open) $('sheet').showModal();
  $('sheetBody').scrollTop = 0;
}
// 낱말 풀이. 상세 창 위에 겹쳐 뜬다
const outside = (t, url) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(t)}</a>`;
async function showWord(id) {
  await easy();
  const w = db.words.find(x => x.id === id), see = (w?.see || []).map(k => db.words.find(x => x.id === k)).filter(Boolean);
  if (!w) return toast('이 풀이를 찾지 못했어요.');
  $('wordBody').innerHTML = `<div class="top"><span>${pic('words', 24)}낱말 풀이 · ${esc(w.g)}</span><button data-act="shut" aria-label="닫기">${ic('x')}</button></div>
    <div class="body"><h2 id="wordTitle">${esc(w.t)}</h2><p class="say">${rich(w.s)}</p>${mix(w.b)}${w.tip ? `<p class="tip">${rich(w.tip)}</p>` : ''}${w.src ? `<p class="src">자료: ${w.src.map(x => outside(...x)).join(', ')}</p>` : ''}
    ${see.length ? `<h3>함께 보면 좋은 말</h3><div class="see">${see.map(x => `<a class="pill word" href="#w-${esc(x.id)}">${esc(x.t)}</a>`).join('')}</div>` : ''}</div>`;
  mark($('wordBody'), id);
  if (!$('word').open) $('word').showModal();
  $('wordBody').scrollTop = 0;
}
// 글 속의 말을 누르면 주소는 그대로 두고 뒤로 가기 자리만 하나 만든다. 뒤로 가면 풀이만 닫히고 보던 곳이 남는다
function peek(id) {
  try {
    if (/^#w-/.test(location.hash)) history.replaceState(null, '', '#w-' + id);
    else history[history.state?.word ? 'replaceState' : 'pushState']({ word: id }, '');
  } catch { /* 자리를 못 만들어도 풀이는 연다 */ }
  showWord(id);
}
function shut() {
  if (history.state?.word) return history.back();
  if (!/^#w-/.test(location.hash)) return $('word').close();
  if (inApp) history.back(); else location.hash = 'words';
}
const find = (layer, id) => (layer === 'press' ? [...db.press, ...(months.major || []), ...deep.rows] : layer === 'services' ? db.services || [] : db.agenda?.tasks || []).find(r => String(r.id) === id) || saved.find(x => x.layer === layer && x.id === id)?.row;

const serviceUrl = (r, d) => safeUrl(d?.url) || (r.seq ? `https://plus.gov.kr/portal/benefitV2/benefitTotalSrvcList/benefitSrvcDtl?svcSeq=${r.seq}&bnefType=all&svcId=${encodeURIComponent(r.id)}` : 'https://plus.gov.kr/');
const pressUrl = r => 'https://www.korea.kr/briefing/pressReleaseView.do?newsId=' + encodeURIComponent(r.id);

// 과제 이름과 소제목에서 드문 낱말일수록 크게 쳐서, 같은 분야 안에서 가까운 발표·혜택을 찾는다
const STOP = new Set(('위한 통한 대한 있는 하는 따른 없는 지원 강화 확대 추진 구축 조성 개선 혁신 육성 활성화 실현 확립 보장 제공 도입 마련 대응 체계 기반 제도 정책 사업 서비스 관리 국민 국가 대한민국 정부 사회 미래 향상 함께 '
  + '모두 든든한 투명성 책임성 안전한 건강한 국제사회 새로운 지속가능한 맞춤형 촘촘한 두텁고 전국 국내 글로벌 세계 경쟁력 선진화 내실화 고도화 수준 제고 확산 신속 역량 전문 전문성 인프라 거버넌스 시설 책임 참여 안정 협력 예방 통제 불합리한 사람 환경 누구나 획득 진입 '
  + '운영 투자 공급 부담 완화 해소 사각지대 성장 발전 완성 정상화 시스템 플랫폼 생태계 네트워크 인재 양성 주도 중심 연계 통합 효율화 합리화 최고 최대 신규 기본 종합 특별 국가책임 권리 가치 규제').split(' '));
const words = task => [...new Set([task.title, ...task.heads].join(' ').split(/[^0-9A-Za-z가-힣]+/)
  .map(w => (w.length > 2 ? w.replace(/(으로|에서|에게|하는|되는|을|를|의|로|과|와|에|이|가|은|는)$/, '') : w).toLowerCase()).filter(w => w.length > 1 && !STOP.has(w)))];
function nearest(task, rows) {
  const pool = rows.filter(r => r.topic?.some(t => task.topic.includes(t))).map(r => [r, (' ' + (r.title || r.name)).toLowerCase().replace(/[^0-9a-z가-힣]+/g, ' ')]);
  const score = new Map();
  for (const w of words(task)) {
    const found = pool.filter(([, t]) => t.includes(w.length > 2 ? w : ' ' + w));  // 두 글자 낱말은 단어 첫머리에서만
    const rare = found.length / pool.length < 0.03, gain = Math.log(pool.length / (found.length || 1)) * (w.length > 2 ? 1.3 : 1);
    for (const [r] of found) { const s = score.get(r) || [0, 0, 0]; s[0] += gain; s[1] += rare && w.length > 2 ? 1 : 0; s[2]++; score.set(r, s); }
  }
  return [...score].filter(([, s]) => s[0] >= 4.5 && (s[1] || s[2] > 1)).sort((x, y) => y[1][0] - x[1][0]).slice(0, 5).map(x => x[0]);
}
const known = () => [...new Map([...db.press, ...(months.major || []), ...deep.rows].map(r => [r.id, r])).values()];
const list = (h, items) => (items?.length ? `<h3>${h}</h3><ul class="lines">${items.map(x => (/^[*※]/.test(x) ? `<li class="note2">${esc(x)}</li>` : `<li>${esc(x)}</li>`)).join('')}</ul>` : '');
// 정부24의 나이 칸에는 글에 없는 조건이 적혀 있을 때가 많다(예: 근로·자녀장려금 18~65세). 받을 수 있는 사람이 포기하지 않도록 그럴 때는 밝혀 적는다
function ageText(r, d) {
  if (!r.age || !d) return '';
  const [lo, hi] = r.age, text = [r.name, r.sum, d.target, d.criteria, d.content].join(' ');
  const has = re => new RegExp(`(^|\\D)${re}`).test(text), aged = n => has(`${n}\\s*(세|살|(이상)?\\s*[~∼～〜–-]\\s*만?\\s*\\d+\\s*(세|살))`);
  const sure = (!lo || aged(lo) || has(`${lo - 1}\\s*세\\s*초과`)) && (!hi || aged(hi) || has(`${hi + 1}\\s*세\\s*미만`));
  if (!sure && !hi && (lo === 18 || lo === 19)) return '';  // '성인'이라는 뜻뿐이고 글에도 없으면 군더더기다
  return [lo && `${lo}세부터`, hi && `${hi}세까지`].filter(Boolean).join(' ') + (sure ? '' : '. 글에 없는 나이라 실제 조건과 다를 수 있어요.');
}
const SAME = /^[○ㅇ\s]*지원\s?(?:대상|요건)(?:기준)?과 동일함?[\s.]*$/;  // 선정 기준 칸에 이 말만 적힌 글이 많다
const fold = (h, inner) => (inner ? `<details class="raw"><summary>${h}${ic('down')}</summary>${inner}</details>` : '');
// 쉬운 설명에 덧붙이는 글: 바뀌는 점, 보기, 조심할 점, 정부24 말고 맞춰 본 자료
const notes = e => (e.new ? `<section class="next"><h3>${esc(e.new.t)}</h3>${[].concat(e.new.p).map(p => (typeof p === 'string' ? `<p>${rich(p)}</p>` : draw([p]))).join('')}<p class="src">${outside(e.new.by || '정책브리핑 발표 보기', e.new.url)}</p></section>` : '')
  + (e.eg ? `<h3>예를 들면</h3>${mix(e.eg)}` : '') + (e.care ? `<h3>놓치기 쉬운 점</h3><ul class="lines">${e.care.map(x => `<li>${rich(x)}</li>`).join('')}</ul>` : '')
  + (e.see ? `<h3>함께 보면 좋은 혜택</h3><div class="see">${e.see.map(id => db.services.find(x => x.id === id)).filter(Boolean).map(x => `<a class="pill" href="#s-${esc(x.id)}">${esc(x.name)}</a>`).join('')}</div>` : '')
  + (e.ref ? `<p class="src">숫자를 맞춰 본 곳: ${e.ref.map(([t, u]) => outside(t, u)).join(', ')}</p>` : '');
const open = {
  press(r) {
    sheet('press', r, (r.sum ? `<p class="say">${esc(r.sum)}</p>` : '') + dl([['발표한 곳', [r.org, ...(r.with || [])].join(', ')], ['발표한 날', `${day(r.date)} ${weekday(r.date)}`], ['종류', MAJOR[r.major]], ['분야', topics(r)]]), pressUrl(r), '정책브리핑에서 보기');
  },
  async services(r) {
    const show = (inner, d) => sheet('services', r, inner, serviceUrl(r, d), '정부24에서 보기'), mine = location.hash, hand = easy();
    show(`<p class="say">${esc(r.sum)}</p>${bones(3, '자세한 내용을 불러오는 중이에요.')}`);
    let d = null;
    try { d = (await load(`services/${String(shardOf(r.id)).padStart(2, '0')}.json`)).find(x => x.id === r.id); } catch { /* 아래에서 안내 */ }
    await hand;
    if (location.hash !== mine || !$('sheet').open) return;
    if (!d) return show(`<p class="say">${esc(r.sum)}</p>${blank('empty', '자세한 내용을 불러오지 못했어요.', '정부24에서 확인해 주세요.')}`);
    const e = db.easy.get(r.id), now = e && sign(d) === e.src, age = ageText(r, d), sure = age && !age.includes('.');  // 마침표가 있으면 주의 말이 붙은 나이다
    const to = now && 'apply' in e ? e.apply : d.apply, apply = safeUrl(to) ? `<a class="apply" href="${esc(to)}" target="_blank" rel="noopener">${esc((now && e.go) || '온라인으로 신청하기')}${ic('out')}</a>` : '';
    const seen = flow(r, d, { age: sure ? age : '', apply, e: now ? e : null }), raw = skip => (skip.target ? '' : block('지원 대상', d.target, 'target')) + (SAME.test(d.criteria) ? '' : block('선정 기준', d.criteria))
      + (skip.content ? '' : block('지원 내용', d.content, 'content')) + (skip.due ? '' : block('신청 기한', d.due)) + (skip.how ? '' : block('신청 방법', d.how?.split('||').join(', '))) + block('낼 서류', d.docs);
    show(`<p class="say">${now ? rich(e.one) : esc(d.sum || r.sum)}</p>`
      + (now ? `<p class="ours">${pic('idea', 20)}원문을 쉬운 말로 풀어 썼어요. ${day(e.on)}에 맞춰 봤어요.</p>` : '') + seen.html
      + (now ? notes(e) : e ? fold('쉬운 설명', `<p class="ours">${day(e.on)}에 쓴 뒤 원문이 바뀌었어요. 금액과 조건은 원문에서 다시 확인하세요.</p><p class="say">${rich(e.one)}</p>${flow(r, d, { apply, e }).html}${notes(e)}`) : '')
      + (now ? fold('정부24 원문', raw(seen.whole)) : raw(seen.whole))
      + dl([['담당', [r.org, d.dept].filter(Boolean).join(' ')], ['나이', sure || now ? '' : age], ['고친 날', d.upd && day(d.upd)], ['대상 분류', r.who?.length && !now ? `${r.who.join(', ')}. 자동으로 나눈 거라 틀릴 수 있어요.` : '']]), d);
  },
  async agenda(r) {
    const facts = dl([['번호', `${r.no ?? r.id}번`], ['국정목표', r.goal], ['추진전략', r.strategy], ['주관', [].concat(r.org).join(', ')]]);
    const show = (inner, url) => sheet('agenda', r, facts + inner, url || r.url || db.agenda?.url, '원문(PDF) 보기');
    show(bones(3, '자세한 내용을 불러오는 중이에요.'));
    const mine = location.hash;
    let d = null;
    try { d = (await load('agenda-detail.json')).find(x => x.id === r.id); } catch { /* 아래에서 안내 */ }
    if (location.hash !== mine || !$('sheet').open) return;
    const near = (layer, rows, title) => { const f = r.heads ? nearest(r, rows) : []; return f.length ? `<h3>${title}</h3><div class="brief near">${f.map(x => row[layer](x, true)).join('')}</div>` : ''; };
    const points = d?.points.map(p => `<li><b>${esc(p.h)}</b> ${esc(p.t)}${p.s.length ? `<ul>${p.s.map(x => x.replace(/^-\s*/, '')).map(x => `<li class="${/^[*※]/.test(x) ? 'note2' : ''}">${esc(x)}</li>`).join('')}</ul>` : ''}</li>`).join('');
    show((d ? list('과제 목표', d.aim) + `<h3>주요 내용</h3><ul class="points">${points}</ul>` + list('기대 효과', d.effect) : blank('empty', '자세한 내용을 불러오지 못했어요.', '원문에서 확인해 주세요.'))
      + near('press', known(), '비슷한 낱말이 나온 발표') + near('services', db.services || [], '비슷한 낱말이 나온 혜택'));
  },
};

/* ---------- 주소(#) ---------- */
// 홈에서 찾던 분야와 검색어는 주소에 적어 둔다(#topic-housing, #index?q=월세&t=housing). 뒤로 가기가 통하고 주소를 그대로 나눌 수 있다
function hashOf(v) {
  const q = state.q.trim(), t = state.topic;
  if (v !== 'index' || (!q && !t)) return v;
  return q ? 'index?' + new URLSearchParams(t ? { q, t } : { q }) : 'topic-' + t;
}
function route() {
  const h = location.hash.slice(1), m = /^([pstw])-([\w-]+)$/.exec(h);
  if (m) {
    const layer = m[1] === 'w' ? 'words' : Object.keys(PREFIX).find(k => PREFIX[k] === m[1]);
    if (!inApp) state.view = layer;
    render();
    if (layer === 'words') return void showWord(m[2]);
    if ($('word').open && !history.state?.word) $('word').close();
    openWhenReady(layer, m[2], h);
    return;
  }
  if ($('word').open) $('word').close();
  if ($('sheet').open) $('sheet').close();
  const [name, query] = h.split('?'), v = Object.hasOwn(TITLES, name) ? name : 'index', p = new URLSearchParams(v === 'index' ? query : ''), was = hashOf(state.view);
  const topic = /^topic-(\w+)$/.exec(name)?.[1] || p.get('t') || '';
  if (v === 'index') {
    Object.assign(state, { q: p.get('q') || '', topic, org: '', major: '', group: '', who: '', kind: '' });  // 홈에는 뒤의 다섯 조건을 보여줄 칸이 없다
    if (db.meta && !Object.hasOwn(topicLabel, state.topic)) state.topic = '';
    if ($('q').value.trim() !== state.q) $('q').value = state.q;
  }
  state.view = v;
  if (hashOf(v) !== was) { state.shown = PAGE; scrollTo(0, 0); }
  render();
}
async function openWhenReady(layer, id, h) {
  if (location.hash.slice(1) !== h || failed.meta) return;
  const r = db.meta && find(layer, id);
  if (r) return open[layer](r);
  const came = db.meta && (ready[layer]() || failed[layer]) && (layer !== 'press' || ((months.loaded.size > 1 || months.all.length < 2 || failed.press) && (months.major || failed.major)));
  if (!came) return void setTimeout(() => openWhenReady(layer, id, h), 150);
  const next = layer === 'press' && months.all.find(m => !months.loaded.has(m));  // 오래된 글의 주소로 들어오면 그 달까지 받아 본다
  if (next) { try { await loadMonth(next); } catch { return toast('지난 발표를 불러오지 못했어요. 새로 고쳐 주세요.'); } return openWhenReady(layer, id, h); }
  toast(failed[layer] ? '자료를 불러오지 못했어요. 새로 고쳐 주세요.' : '이 정책을 찾지 못했어요. 주소가 바뀌었거나 자료에서 빠졌을 수 있어요.');
}
function closeSheet() {
  if (inApp) history.back(); else location.hash = state.view;
}

/* ---------- 누르기·입력 ---------- */
let timer;
// 상세 창은 맨 위 층에 떠서 바깥의 안내를 가린다. 창이 열려 있으면 창 안에 띄운다
function toast(t) {
  const el = $($('sheet').open ? 'sheetToast' : 'toast');
  $('toast').hidden = $('sheetToast').hidden = true;
  el.textContent = t; el.hidden = false;
  clearTimeout(timer); timer = setTimeout(() => { el.hidden = true; }, 3200);
}
function set(patch) {
  const typing = state.q.trim() && patch.q?.trim();  // 이어서 치는 동안에는 뒤로 가기 자리를 새로 만들지 않는다
  Object.assign(state, { shown: PAGE }, patch);
  if (state.view === 'index' && hashOf('index') !== (location.hash.slice(1) || 'index')) try { history[typing ? 'replaceState' : 'pushState'](null, '', '#' + hashOf('index')); } catch { /* 주소를 못 바꿔도 화면은 그대로 쓴다 */ }
  render();
}
function goView(v, patch = {}) { Object.assign(state, { shown: PAGE }, patch); const h = hashOf(v); if (location.hash.slice(1) === h) { state.view = v; render(); } else location.hash = h; scrollTo(0, 0); }

async function copyTable() {
  const v = state.view, all = x => [].concat(x ?? []).join(', '), cells = {
    press: r => [r.date, all([r.org, ...(r.with || [])]), r.title, MAJOR[r.major] || '', topics(r), pressUrl(r)],
    services: r => [r.name, r.org, all(r.kind), r.sum, r.due, serviceUrl(r)],
    agenda: r => [String(r.no ?? r.id), r.title, all(r.org), r.strategy || '', r.goal || '', r.url || ''],
  };
  const heads = { press: ['날짜', '부처', '제목', '종류', '분야', '주소'], services: ['이름', '담당', '지원 형태', '요약', '신청 기한', '주소'], agenda: ['번호', '과제', '주관', '추진전략', '국정목표', '주소'] };
  let rows, head, total = 0;
  if (v === 'saved') {
    head = ['구분', '날짜', '기관', '이름', '주소'];
    rows = get.saved().map(({ layer, row: r }) => [NAME[layer], r.date || '', all([].concat(r.org, r.with || [])), r.title || r.name, cells[layer](r).at(-1)]);
  } else if (v === 'agenda' && state.group) {
    head = ['대상', '과제', '내용', '부처'];
    rows = get.group().map(c => [state.group, c.title, c.items.join(' / '), all(c.org)]);
  } else { const found = get[v](); head = heads[v]; total = found.length; rows = found.slice(0, COPY_MAX).map(cells[v]); }
  const flat = s => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
  const text = [head, ...rows].map(r => r.map(flat).join('\t')).join('\n');
  const htmlText = `<table border="1"><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${esc(flat(c))}</td>`).join('')}</tr>`).join('')}</table>`;
  try {
    if (window.ClipboardItem && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([htmlText], { type: 'text/html' }) })]);
    else await navigator.clipboard.writeText(text);
    toast(total > rows.length ? `${num(total)}건 가운데 앞에서부터 ${num(rows.length)}건을 복사했어요. 더 필요하면 조건을 좁혀 주세요.` : `${num(rows.length)}건을 표로 복사했어요. 한글이나 엑셀에 붙여넣으세요.`);
  } catch { try { await navigator.clipboard.writeText(text); toast(`${num(rows.length)}건을 복사했어요.`); } catch { toast('이 브라우저에서는 복사할 수 없어요.'); } }
}

const acts = {
  more() { state.shown += PAGE; render(); },
  reset() { $('q').value = ''; Object.assign(state, { q: '', topic: '', org: '', major: '', group: '', sido: '', sgg: '', who: '', kind: '' }); store.set('policy.region', {}); set({}); },
  deep: deepSearch,
  async older(b) { b.disabled = true; b.textContent = '불러오는 중이에요.'; try { await loadMonth(b.dataset.month); state.shown += PAGE; } catch { delete drawn.main; toast('불러오지 못했어요. 다시 눌러 주세요.'); } render(); },
  clear() { $('q').value = ''; set({ q: '' }); $('q').focus(); },
  // 지역을 아직 안 골랐으면 고르는 상자까지 열어 준다
  near() { addEventListener('hashchange', () => { const s = $('fSido'); s?.focus(); if (!state.sido) try { s.showPicker(); } catch { /* 못 열면 직접 누르면 된다 */ } }, { once: true }); goView('services', { who: '', kind: '' }); },
  copy: copyTable,
  close: closeSheet,
  shut,
  save(b) {
    const r = find(b.dataset.layer, b.dataset.id); if (!r) return;
    toggleSave(b.dataset.layer, r);
    const on = isSaved(b.dataset.layer, r.id);
    b.setAttribute('aria-pressed', on); b.innerHTML = keepLabel(on);
    toast(on ? '보관함에 넣었어요.' : '보관함에서 뺐어요.'); render();
  },
  async link(b) { try { await navigator.clipboard.writeText(b.dataset.url); toast('주소를 복사했어요.'); } catch { toast(b.dataset.url); } },
};
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
document.addEventListener('click', e => {
  const a = e.target.closest('a');
  if (a?.matches('.word') && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); return peek(a.hash.slice(3)); }
  if (a?.matches('.row,.hint')) inApp = true;
  if (a?.matches('.bar a') && a.hash === (location.hash || '#index')) scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });  // 지금 보는 탭을 다시 누르면 맨 위로
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.act) return acts[b.dataset.act](b);
  if (b.dataset.nudge) return tune(e);
  if (b.dataset.jump) { const h = $('sheetBody').querySelector(`[data-part="${b.dataset.jump}"]`); h?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' }); return h?.focus({ preventScroll: true }); }
  if (b.dataset.q) { $('q').value = b.dataset.q; return set({ q: b.dataset.q }); }
  if ('only' in b.dataset) { set({ topic: b.dataset.only }); scrollTo(0, 0); return document.querySelector(`[data-only="${b.dataset.only}"]`)?.focus({ preventScroll: true }); }
  if (b.dataset.topic) { $('q').value = ''; return goView(b.dataset.go || 'index', { topic: b.dataset.topic, q: '', org: '', major: '', group: '', who: '', kind: '' }); }
  if (!b.dataset.go) return;
  goView(b.dataset.go, b.dataset.major ? { major: b.dataset.major } : b.dataset.who ? { who: b.dataset.who, kind: '' } : b.dataset.go === 'agenda' ? { group: '' } : {});
  if (b.dataset.deep) deepSearch();
});
document.addEventListener('change', e => {
  const map = { fTopic: 'topic', fOrg: 'org', fSido: 'sido', fSgg: 'sgg', fWho: 'who', fKind: 'kind', fSort: 'sort', fMajor: 'major', fGroup: 'group' }, id = e.target.id;
  if (!map[id] && id !== 'fNation') return;
  const patch = id === 'fNation' ? { nation: e.target.checked } : { [map[id]]: e.target.value };
  if (id === 'fSido') patch.sgg = '';
  set(patch);
  if (/fSido|fSgg|fNation/.test(id)) store.set('policy.region', { sido: state.sido, sgg: state.sgg, nation: state.nation });
});
document.addEventListener('input', tune);
WIDE.addEventListener('change', render);
let typing;
$('q').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => set({ q: $('q').value }), 160); });
$('searchForm').addEventListener('submit', e => { e.preventDefault(); clearTimeout(typing); set({ q: $('q').value }); $('q').blur(); });
$('sheet').addEventListener('cancel', e => { e.preventDefault(); closeSheet(); });
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });
$('word').addEventListener('cancel', e => { e.preventDefault(); shut(); });
$('word').addEventListener('click', e => { if (e.target === $('word')) shut(); });
addEventListener('popstate', () => {
  const id = history.state?.word;
  if (id && $('sheet').open) showWord(id); else if (!id && $('word').open && !/^#w-/.test(location.hash)) $('word').close();
});
addEventListener('hashchange', () => { route(); if (!/^#[pstw]-/.test(location.hash)) inApp = false; });

const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ state }));
if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
}

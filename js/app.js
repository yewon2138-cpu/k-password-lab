/* =========================================================
 * app.js — 화면 동작 (v2.0)
 * ========================================================= */
(function () {
  'use strict';

  const APP_VERSION = 'v2.0';
  const ZXCVBN_VERSION = '4.4.2';
  const $ = function (id) { return document.getElementById(id); };
  let D = null;            // 합쳐진 사전 (Dictionaries.build 결과)
  let V = null;            // 사전 무결성 검사 결과
  let lastRecords = [];

  /* ---------- 공통 도우미 ---------- */
  // 사용자가 입력한 글자를 HTML 코드로 해석하지 않도록 변환 (XSS 방지)
  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtGuesses(g) {
    if (g < 1e6) return Math.round(g).toLocaleString('ko-KR');
    const e = Math.floor(Math.log10(g));
    return (g / Math.pow(10, e)).toFixed(2) + ' × 10<sup>' + e + '</sup>';
  }
  const f2 = function (v) { return isNaN(v) ? '—' : v.toFixed(2); };
  const pct = function (v) { return isNaN(v) ? '—' : v.toFixed(1) + '%'; };
  function setPill(id, cls, text) { const p = $(id); p.className = 'pill ' + cls; p.lastChild.textContent = text; }
  function rk(v) { return v === null || v === undefined ? '없음' : v; }
  function hasDict(id) { return D.dicts.some(function (d) { return d.id === id; }); }

  /* ---------- 1. zxcvbn 불러오기 (4.4.2 고정, 두 방식이 같은 함수 사용) ---------- */
  const SOURCES = [
    { url: 'https://cdn.jsdelivr.net/npm/zxcvbn@4.4.2/dist/zxcvbn.js', name: 'jsDelivr' },
    { url: 'https://cdnjs.cloudflare.com/ajax/libs/zxcvbn/4.4.2/zxcvbn.js', name: 'cdnjs' },
    { url: 'vendor/zxcvbn.js', name: '로컬 vendor' }
  ];
  function loadZxcvbn(i) {
    return new Promise(function (resolve, reject) {
      if (typeof window.zxcvbn === 'function') return resolve('이미 로드됨');
      if (i >= SOURCES.length) return reject(new Error('zxcvbn 로드 실패'));
      const s = document.createElement('script');
      s.src = SOURCES[i].url;
      s.onload = function () { typeof window.zxcvbn === 'function' ? resolve(SOURCES[i].name) : loadZxcvbn(i + 1).then(resolve, reject); };
      s.onerror = function () { s.remove(); loadZxcvbn(i + 1).then(resolve, reject); };
      document.head.appendChild(s);
    });
  }

  /* ---------- 2. 폰트가 실제로 로드되었는지 확인 ---------- */
  async function checkFonts() {
    try {
      await Promise.all([document.fonts.load('16px "Pretendard Variable"', '가A'), document.fonts.load('700 16px "Inter Variable"', 'K')]);
      await document.fonts.ready;
      const loaded = {};
      document.fonts.forEach(function (f) { if (f.status === 'loaded') loaded[f.family.replace(/["']/g, '')] = true; });
      const p = !!loaded['Pretendard Variable'], i = !!loaded['Inter Variable'];
      setPill('stFont', p && i ? 'ok' : 'err', p && i ? 'Pretendard · Inter 적용' : '폰트 일부 미적용(' + (p ? '' : 'Pretendard ') + (i ? '' : 'Inter') + ') — 기본 글꼴 사용');
    } catch (e) { setPill('stFont', 'err', '폰트 확인 불가'); }
  }

  /* ---------- 3. 탭 ---------- */
  function initTabs() {
    document.querySelectorAll('.tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (b) { b.classList.remove('active'); });
        document.querySelectorAll('.panel').forEach(function (p) { p.classList.remove('active'); });
        btn.classList.add('active');
        $('tab-' + btn.dataset.tab).classList.add('active');
      });
    });
  }

  /* ---------- 4. 단일 분석 ---------- */
  function meter(score, cls) {
    let bars = '';
    for (let i = 0; i < 4; i++) bars += '<span class="' + (i < score ? 'on' : '') + '"></span>';
    return '<div class="meter ' + cls + '"><b>' + score + '</b><div class="bars">' + bars + '</div></div>';
  }
  function patternsHtml(list) {
    return '<div class="patterns">' + list.map(function (p) {
      return '<div><div class="pt' + (p.isKorean ? ' ko' : '') + '"><code>' + esc(p.token) + '</code><span class="lbl">' + esc(p.label) +
        '</span><span class="lg">log₁₀ ' + p.guesses_log10.toFixed(2) + '</span></div>' +
        (p.children ? '<div class="pt-children"><span class="sub">반복 단위 “' + esc(p.baseToken) + '” 분석</span>' + patternsHtml(p.children) + '</div>' : '') +
        '</div>';
    }).join('') + '</div>';
  }
  function catSummary(rec, dictId) {
    if (!hasDict(dictId)) return '<span class="no">사전 미적용</span>';
    const c = rec.candidates.filter(function (x) { return x.sources.some(function (s) { return s.dict === dictId; }); });
    const f = rec.finals.filter(function (x) { return x.sources.some(function (s) { return s.dict === dictId; }); });
    if (!c.length && !f.length) return '<span class="no">없음</span>';
    return '<span class="yes">후보 ' + c.length + '개</span><span class="sub">최종 반영 ' + f.length + '개</span>';
  }

  function runSingle() {
    const text = $('singleInput').value;
    const out = $('singleResult');
    if (!text) { out.innerHTML = ''; return; }
    if (typeof window.zxcvbn !== 'function') { out.innerHTML = '<div class="empty-state">zxcvbn이 아직 로드되지 않았습니다.</div>'; return; }
    const r = Evaluator.evaluate(text, D);
    const dLog = r.improved.guesses_log10 - r.base.guesses_log10;
    const dScore = r.improved.score - r.base.score;
    const finalTxt = r.finalDetected
      ? '<span class="yes">반영됨</span><span class="sub">' + (r.finals.some(function (f) { return f.viaRepeat; }) ? '반복 패턴 내부 포함' : '최상위 분해') + '</span>'
      : r.candidateDetected ? '<span class="partial">미반영</span><span class="sub">후보는 있으나 사용되지 않음</span>' : '<span class="no">해당 없음</span>';

    // 후보 + 최종 반영 표
    const rows = [];
    r.candidates.forEach(function (c) {
      const fin = r.finals.some(function (f) { return f.key === c.key; });
      c.sources.forEach(function (s) {
        rows.push('<tr><td class="mono">' + esc(c.token) + '</td><td class="num">' + (c.i + 1) + '–' + (c.j + 1) + '</td><td>' + esc(s.label) +
          (c.reversed ? ' · 역순' : '') + '</td><td>' + esc(s.word) + '</td><td class="num">' + (s.rank || '—') + '</td><td class="num">' + rk(s.freqRank) +
          '</td><td>' + (fin ? '<span class="tag y">최종 반영</span>' : '<span class="tag c">후보만</span>') + '</td></tr>');
      });
    });
    r.finals.forEach(function (f) {   // l33t 등 후보 탐색 범위 밖에서 zxcvbn이 찾은 것
      if (r.candidates.some(function (c) { return c.key === f.key; })) return;
      const s = f.sources[0] || { label: '한국어 사전', word: Hangul.engToKor(f.key), freqRank: '—' };
      rows.push('<tr><td class="mono">' + esc(f.token) + '</td><td class="num">—</td><td>' + esc(s.label) + (f.l33t ? ' · l33t' : '') +
        '</td><td>' + esc(s.word) + '</td><td class="num">' + f.rank + '</td><td class="num">' + rk(s.freqRank) + '</td><td><span class="tag y">최종 반영</span></td></tr>');
    });

    out.innerHTML =
      '<div class="verdict">' +
        '<div><div class="k">한영 자판 역변환 (참고용 · 탐지 근거 아님)</div><div class="v rev">' + esc(r.reverse) + '</div></div>' +
        '<div><div class="k">한국어 어휘 패턴</div><div class="v">' + catSummary(r, 'vocab') + '</div></div>' +
        '<div><div class="k">한국인 이름 패턴</div><div class="v">' + catSummary(r, 'names') + '</div></div>' +
        '<div><div class="k">추가 사전의 최종 평가 반영</div><div class="v">' + finalTxt + '</div></div>' +
      '</div>' +
      '<div class="card section"><div class="table-wrap"><table class="compare"><thead><tr><th>항목</th>' +
        '<th><span class="mhead"><i class="dot base"></i>기존 zxcvbn</span></th><th><span class="mhead"><i class="dot imp"></i>개선 (+ 한국어 사전)</span></th><th>변화</th></tr></thead><tbody>' +
        '<tr><th>강도 점수 (0~4)</th><td>' + meter(r.base.score, 'base') + '</td><td>' + meter(r.improved.score, 'imp') + '</td><td class="delta' + (dScore < 0 ? ' down' : '') + '">' + (dScore > 0 ? '+' : '') + dScore + '</td></tr>' +
        '<tr><th>추정 횟수 guesses</th><td class="num">' + fmtGuesses(r.base.guesses) + '</td><td class="num">' + fmtGuesses(r.improved.guesses) + '</td><td class="delta"></td></tr>' +
        '<tr><th>guesses_log10</th><td class="num">' + r.base.guesses_log10.toFixed(3) + '</td><td class="num">' + r.improved.guesses_log10.toFixed(3) + '</td><td class="delta' + (dLog < 0 ? ' down' : '') + '">' + (dLog >= 0 ? '+' : '') + dLog.toFixed(3) + '</td></tr>' +
        '<tr><th>추정 해독 시간<span class="sub">느린 해시, 초당 1만 회 가정</span></th><td>' + esc(r.base.crack) + '</td><td>' + esc(r.improved.crack) + '</td><td></td></tr>' +
      '</tbody></table></div>' +
        '<div class="grid2 pattern-split"><div><div class="eyebrow"><i class="dot base"></i> 기존 방식이 발견한 패턴 (zxcvbn 최종 분해)</div>' + patternsHtml(r.base.sequence) + '</div>' +
        '<div><div class="eyebrow"><i class="dot imp"></i> 개선 방식이 발견한 패턴 (zxcvbn 최종 분해)</div>' + patternsHtml(r.improved.sequence) + '</div></div>' +
      '</div>' +
      '<div class="grid2 section">' +
        '<div class="card"><h3>평가 결과가 달라진 이유</h3><ul class="reason">' + r.reason.map(function (l) {
          return '<li' + (l.indexOf('※') === 0 ? ' class="caveat"' : '') + '>' + esc(l) + '</li>'; }).join('') + '</ul></div>' +
        '<div class="card"><h3>한국어 사전 후보와 최종 반영</h3>' + (rows.length
          ? '<div class="table-wrap"><table class="data"><thead><tr><th>조각</th><th>위치</th><th>사전</th><th>한국어</th><th>rank</th><th>원본 순위</th><th>구분</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>'
          : '<p class="hint" style="margin:0">문자열 안에서 한국어 사전과 일치하는 조각을 찾지 못했습니다' + (D.dicts.length ? '' : ' (적용된 사전 없음)') + '.</p>') +
        '</div>' +
      '</div>';
  }

  /* ---------- 5. 일괄 실험 ---------- */
  // 진로탐구 예비 실험 문자열 15개 — 개발·작동 확인용. 최종 실험에는 새로 만든 데이터를 사용합니다.
  const SAMPLE = [
    '# [개발 확인용] 진로탐구 예비 실험 문자열 15개 — 최종 성능 검증에 사용하지 마세요.',
    '# 형식: 문자열,집단,정답라벨(KO/NON)',
    'notebook,A 영어단어형,NON', 'elephant,A 영어단어형,NON', 'mountain,A 영어단어형,NON', 'sunshine,A 영어단어형,NON', 'keyboard,A 영어단어형,NON',
    'dnflskfk,B 한영변환형,KO', 'gkfngkfn,B 한영변환형,KO', 'chzhfflt,B 한영변환형,KO', 'dkdltmxl,B 한영변환형,KO', 'goqkfkrl,B 한영변환형,KO',
    'nhrjyqtm,C 무작위형,NON', 'zfzobtxy,C 무작위형,NON', 'ppkhiblj,C 무작위형,NON', 'hvvtlscp,C 무작위형,NON', 'edrjcedw,C 무작위형,NON'
  ].join('\n');

  function parseBatch(text) {
    const rows = [];
    text.split(/\r?\n/).forEach(function (line) {
      if (!line.trim() || line.trim().charAt(0) === '#') return;
      const sep = line.indexOf('\t') !== -1 ? '\t' : ',';
      const parts = line.split(sep);
      let str = line, group = '미분류', label = '';
      if (parts.length >= 3) {                       // 오른쪽부터: 라벨, 집단, 나머지는 문자열(쉼표 포함 가능)
        label = Evaluator.normLabel(parts[parts.length - 1]);
        group = parts[parts.length - 2].trim() || '미분류';
        str = parts.slice(0, parts.length - 2).join(sep);
      } else if (parts.length === 2) {
        str = parts[0]; group = parts[1].trim() || '미분류';
      }
      if (str.length) rows.push({ text: str, group: group, label: label });
    });
    return rows;
  }

  function runBatch() {
    if (typeof window.zxcvbn !== 'function') { alert('zxcvbn이 아직 로드되지 않았습니다.'); return; }
    const rows = parseBatch($('batchInput').value);
    if (!rows.length) { $('batchSummary').innerHTML = '<div class="empty-state">분석할 문자열이 없습니다.</div>'; $('batchTable').innerHTML = ''; return; }
    lastRecords = rows.map(function (row, i) {
      const r = Evaluator.evaluate(row.text, D);
      r.no = i + 1; r.group = row.group; r.label = row.label;
      return r;
    });
    renderSummary(Evaluator.summarize(lastRecords));
    renderTable(lastRecords);
    $('downloadCsv').disabled = false;
  }

  function kpi(k, v, s) { return '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>'; }

  function renderSummary(S) {
    const ko = lastRecords.filter(function (r) { return r.label === 'KO'; });
    const gain = ko.length ? ko.reduce(function (a, r) { return a + r.improved.guesses_log10 - r.base.guesses_log10; }, 0) / ko.length : NaN;
    const css = getComputedStyle(document.documentElement);
    const cBase = css.getPropertyValue('--chart-base').trim(), cImp = css.getPropertyValue('--chart-imp').trim();

    const groupRows = S.perGroup.map(function (g) {
      return '<tr><td>' + esc(g.group) + '</td><td>' + esc(g.labels) + '</td><td class="num">' + g.n + '</td>' +
        '<td class="num">' + f2(g.baseScore) + '</td><td class="num">' + f2(g.impScore) + '</td>' +
        '<td class="num">' + f2(g.baseLog) + '</td><td class="num">' + f2(g.impLog) + '</td>' +
        '<td class="num">' + g.cand + '/' + g.n + ' (' + pct(g.candRate) + ')</td><td class="num">' + g.fin + '/' + g.n + ' (' + pct(g.finRate) + ')</td></tr>';
    }).join('');

    $('batchSummary').innerHTML =
      '<div class="grid4 section">' +
        kpi('분석 문자열', lastRecords.length + '개', 'KO <span>' + S.koN + '</span> · NON <span>' + S.nonN + '</span> · 미분류 <span>' + S.unlabeled + '</span>') +
        kpi('탐지율 · 최종 반영 기준', pct(S.det.finRate), '<span>' + S.det.fin + '/' + S.koN + '</span> · 후보 기준 <span>' + pct(S.det.candRate) + '</span> (' + S.det.cand + '/' + S.koN + ')') +
        kpi('오탐률 · 최종 반영 기준', pct(S.fp.finRate), '<span>' + S.fp.fin + '/' + S.nonN + '</span> · 후보 기준 <span>' + pct(S.fp.candRate) + '</span> (' + S.fp.cand + '/' + S.nonN + ')') +
        kpi('KO 평균 log₁₀ 변화', isNaN(gain) ? '—' : (gain >= 0 ? '+' : '') + gain.toFixed(2), '개선 − 기존 · 음수는 추정 횟수 감소') +
      '</div>' +
      '<div class="criteria"><b>계산 기준</b> — 탐지율 = KO 중 탐지 수 ÷ KO 수, 오탐률 = NON 중 탐지 수 ÷ NON 수 (미분류 제외). ' +
        '<b>후보</b> = 문자열 안에 사전 키가 들어 있음, <b>최종 반영</b> = zxcvbn 최종 분해(반복 내부 포함)에 한국어 사전 조각이 사용됨. 두 기준은 따로 계산합니다. ' +
        '사전: ' + esc(D.dicts.map(function (d) { return d.label + ' ' + d.meta.version + ' (' + d.userCount + '개)'; }).join(', ') || '없음') +
        ' · user_inputs 지문 <span class="hash">' + esc((V && V.combined ? V.combined.slice(0, 16) : '—')) + '…</span> · zxcvbn ' + ZXCVBN_VERSION + '</div>' +
      '<div class="charts section">' +
        '<div class="card chart-card"><h3>집단별 평균 강도 점수</h3><p class="note">score 0~4</p><div class="chart" id="chScore"></div></div>' +
        '<div class="card chart-card"><h3>집단별 평균 guesses_log10</h3><p class="note">값이 작을수록 추정 횟수가 적음</p><div class="chart" id="chLog"></div></div>' +
        '<div class="card chart-card"><h3>집단별 최종 반영 탐지 비율</h3><p class="note">KO 집단은 탐지율, NON 집단은 오탐률로 읽음</p><div class="chart" id="chRate"></div></div>' +
      '</div>' +
      '<div class="card section"><h3>집단별 요약</h3><div class="table-wrap"><table class="data"><thead><tr><th>집단</th><th>라벨</th><th>n</th>' +
        '<th>기존 score</th><th>개선 score</th><th>기존 log₁₀</th><th>개선 log₁₀</th><th>후보 탐지</th><th>최종 반영</th></tr></thead><tbody>' + groupRows + '</tbody></table></div></div>';

    const cats = S.perGroup.map(function (g) { return g.group; });
    Charts.groupedBar($('chScore'), { categories: cats, yMax: 4, yTicks: [0, 1, 2, 3, 4],
      series: [{ name: '기존', color: cBase, values: S.perGroup.map(function (g) { return g.baseScore; }) },
               { name: '개선', color: cImp, values: S.perGroup.map(function (g) { return g.impScore; }) }] });
    const maxLog = Math.max.apply(null, S.perGroup.map(function (g) { return Math.max(g.baseLog, g.impLog); }));
    const yMax = Math.max(4, Math.ceil(maxLog / 4) * 4);
    Charts.groupedBar($('chLog'), { categories: cats, yMax: yMax, yTicks: [0, yMax / 2, yMax],
      series: [{ name: '기존', color: cBase, values: S.perGroup.map(function (g) { return g.baseLog; }) },
               { name: '개선', color: cImp, values: S.perGroup.map(function (g) { return g.impLog; }) }] });
    Charts.groupedBar($('chRate'), { categories: cats, yMax: 100, yTicks: [0, 50, 100],
      format: function (v) { return v.toFixed(0) + '%'; },
      subLabels: S.perGroup.map(function (g) { return g.labels + ' · 후보 ' + pct(g.candRate); }),
      series: [{ name: '최종 반영 비율', color: cImp, values: S.perGroup.map(function (g) { return g.finRate; }) }] });
  }

  function candText(r) { return r.candidates.map(function (c) { return c.token + '→' + c.sources.map(function (s) { return s.word; }).join('/'); }).filter(uniqF).join(', '); }
  function finText(r) { return r.finals.map(function (f) { return f.token + '→' + (f.sources[0] ? f.sources[0].word : '?') + (f.viaRepeat ? '(반복 내부)' : ''); }).join(', '); }
  function uniqF(x, i, a) { return a.indexOf(x) === i; }

  function renderTable(records) {
    const rows = records.map(function (r) {
      const d = r.improved.guesses_log10 - r.base.guesses_log10;
      return '<tr><td class="num">' + r.no + '</td><td>' + esc(r.group) + '</td><td>' + (r.label || '—') + '</td><td class="mono">' + esc(r.text) + '</td><td>' + esc(r.reverse) + '</td>' +
        '<td class="num">' + r.base.score + ' → ' + r.improved.score + '</td>' +
        '<td class="num">' + r.base.guesses_log10.toFixed(2) + ' → ' + r.improved.guesses_log10.toFixed(2) + '</td>' +
        '<td class="num">' + (d >= 0 ? '+' : '') + d.toFixed(2) + '</td>' +
        '<td>' + (r.candidateDetected ? '<span class="tag c">후보</span> ' : '') + (r.finalDetected ? '<span class="tag y">최종</span>' : (r.candidateDetected ? '' : '<span class="tag n">없음</span>')) + '</td>' +
        '<td class="small">' + esc(finText(r) || candText(r)) + '</td>' +
        '<td class="small">' + esc(Evaluator.patternText(r.base.sequence)) + '</td><td class="small">' + esc(Evaluator.patternText(r.improved.sequence)) + '</td></tr>';
    }).join('');
    $('batchTable').innerHTML = '<div class="card"><h3>문자열별 결과</h3><div class="table-wrap"><table class="data"><thead><tr>' +
      '<th>#</th><th>집단</th><th>라벨</th><th>문자열</th><th>역변환</th><th>score</th><th>log₁₀</th><th>변화</th><th>한국어 패턴</th><th>탐지 내용</th><th>기존 패턴</th><th>개선 패턴</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  /* ---------- 6. CSV (브라우저 안에서 생성, 전송 없음) ---------- */
  function csvCell(v) {
    let s = String(v === undefined || v === null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;      // 엑셀 수식 실행(CSV 인젝션) 방지
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function downloadCsv() {
    if (!lastRecords.length) return;
    const has = function (r, key, dict) { return r[key].some(function (x) { return x.sources.some(function (s) { return s.dict === dict; }); }) ? 'Y' : 'N'; };
    const header = ['번호', '집단', '정답라벨', '문자열', '역변환(참고)', '기존_score', '기존_guesses', '기존_guesses_log10', '기존_패턴',
      '개선_score', '개선_guesses', '개선_guesses_log10', '개선_패턴', 'log10_변화',
      '후보_탐지', '후보_어휘', '후보_이름', '후보_목록', '최종반영_탐지', '최종반영_어휘', '최종반영_이름', '최종반영_반복내부', '최종반영_목록',
      '앱버전', 'zxcvbn버전', '사전목록', 'user_inputs_SHA256'];
    const dictDesc = D.dicts.map(function (d) { return d.id + ' ' + d.meta.version + ' ' + d.meta.entriesSha256.slice(0, 12); }).join(' | ');
    const lines = [header.map(csvCell).join(',')];
    lastRecords.forEach(function (r) {
      lines.push([r.no, r.group, r.label || '미분류', r.text, r.reverse,
        r.base.score, r.base.guesses, r.base.guesses_log10, Evaluator.patternText(r.base.sequence),
        r.improved.score, r.improved.guesses, r.improved.guesses_log10, Evaluator.patternText(r.improved.sequence),
        (r.improved.guesses_log10 - r.base.guesses_log10).toFixed(6),
        r.candidateDetected ? 'Y' : 'N', has(r, 'candidates', 'vocab'), has(r, 'candidates', 'names'), candText(r),
        r.finalDetected ? 'Y' : 'N', has(r, 'finals', 'vocab'), has(r, 'finals', 'names'), r.finals.some(function (f) { return f.viaRepeat; }) ? 'Y' : 'N', finText(r),
        APP_VERSION, ZXCVBN_VERSION, dictDesc, V && V.combined ? V.combined : ''].map(csvCell).join(','));
    });
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'k-password-lab-v2_results_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  /* ---------- 7. 사전 정보 ---------- */
  function renderDict() {
    const el = $('dictInfo');
    let html = '';
    if (!D.dicts.length) {
      html += '<div class="empty-state section"><h3>적용된 한국어 사전이 없습니다</h3>' +
        '<p>국립국어원 「한국어 학습용 어휘 목록」 원본(.txt)으로 <code>data/dict-vocab.js</code>를 만들어 <code>data/</code> 폴더에 올려야 합니다. ' +
        '<a href="tools/build.html">사전 만들기 도구</a>에서 원본 파일을 선택하면 브라우저 안에서 바로 만들 수 있습니다. ' +
        '사전이 없으면 개선 방식은 기존 방식과 같은 결과를 냅니다.</p></div>';
    }
    D.dicts.forEach(function (d) {
      const m = d.meta, s = m.stats;
      const vr = V ? V.per.find(function (p) { return p.id === d.id; }) : null;
      const ex = m.excludedExamples || {};
      html += '<div class="card section"><h2>' + esc(d.label) + ' 사전 <span class="brand-ver">' + esc(m.version) + '</span></h2>' +
        '<dl class="kv" style="margin-top:18px">' +
        '<dt>원본 자료</dt><dd>' + esc(m.publisher) + ', 「' + esc(m.title) + '」' + (m.url ? ' — <a href="' + esc(m.url) + '" target="_blank" rel="noopener noreferrer">' + esc(m.url) + '</a>' : '') + '</dd>' +
        '<dt>이용 조건</dt><dd>' + esc(m.license) + '</dd>' +
        '<dt>자료 기준 연도</dt><dd>' + esc(m.baseYear) + '</dd>' +
        '<dt>선정 기준</dt><dd>' + esc(m.selection) + '</dd>' +
        '<dt>rank 기준</dt><dd>' + esc(m.rankBasis) + '</dd>' +
        '<dt>전처리 규칙</dt><dd>' + m.rules.map(esc).join('<br>') + '</dd>' +
        '<dt>원본 항목 수</dt><dd><b>' + s.raw.toLocaleString() + '</b>개</dd>' +
        '<dt>제외 내역</dt><dd>형식(접사·어미·띄어쓰기 등) ' + s.badFormat + ' · 동형어 중복 ' + s.duplicate + ' · 역변환 불일치 ' + s.roundTripFail +
          ' · 영문 ' + m.minKeyLength + '자 미만 ' + s.tooShort + ' · 대소문자 충돌 ' + s.caseCollision +
          '<span class="sub">예) 형식: ' + esc((ex.badFormat || []).slice(0, 6).join(', ')) + ' / 짧음: ' + esc((ex.tooShort || []).slice(0, 6).join(', ')) +
          ' / 충돌: ' + esc((ex.caseCollision || []).slice(0, 4).join(', ')) + '</span></dd>' +
        '<dt>실제 적용 수</dt><dd><b class="yes">' + s.applied.toLocaleString() + '</b>개 (중복 제거 후 고유 단어 ' + s.unique.toLocaleString() + '개 중)' + (s.appliedWithoutRank ? '<span class="sub">이 중 원본에 빈도 순위가 없는 항목 ' + s.appliedWithoutRank + '개는 rank 맨 뒤에 배치</span>' : '') + '</dd>' +
        '<dt>생성일</dt><dd>' + esc(m.buildDate) + '</dd>' +
        '<dt>원본 파일 SHA-256</dt><dd class="hash">' + esc(m.sourceFileName) + '<br>' + esc(m.sourceFileSha256) + '</dd>' +
        '<dt>적용 항목 SHA-256</dt><dd class="hash">' + esc(m.entriesSha256) + '<br>' + (vr ? (vr.ok === null ? '브라우저 재계산 불가(https 필요)' : vr.ok ? '<span class="yes">✓ 브라우저 재계산 결과와 일치</span>' : '<span style="color:var(--bad)">✗ 불일치 — 파일이 바뀜</span>') : '') + '</dd>' +
        '</dl></div>';
    });
    if (!hasDict('names')) {
      html += '<div class="card section"><h2>한국인 이름 사전 <span class="brand-ver" style="color:var(--warn);background:rgba(242,196,109,.12)">미적용</span></h2>' +
        '<p class="lead" style="margin-top:10px">이번 탐구에서는 적용하지 않고 <b>후속 개선 방향</b>으로 남겼습니다. 대법원 이름 통계는 내려받을 수 있는 파일 형태로 제공되지 않으며, 출처를 확인할 수 없는 이름 목록은 만들지 않았습니다. ' +
        '자료를 확보하면 <code>node tools/build_dictionary.js names 파일.csv</code>로 추가할 수 있습니다(README 참고). ' +
        '성씨는 대부분 영문 2~3자(김 = rla, 이 = dl)라 최소 탐지 길이 기준 아래여서 단독 탐지 대상에서 제외됩니다.</p></div>';
    }
    if (D.dicts.length) {
      html += '<div class="card section"><h2>합쳐진 user_inputs</h2><dl class="kv" style="margin-top:18px">' +
        '<dt>전체 항목 수</dt><dd>' + D.userInputs.length.toLocaleString() + '개' + (D.crossDup ? ' (사전 간 같은 키 ' + D.crossDup + '개는 한 번만)' : '') + '</dd>' +
        '<dt>최소 탐지 길이</dt><dd>영문 자판 문자열 ' + D.minKeyLength + '자 이상</dd>' +
        '<dt>user_inputs SHA-256</dt><dd class="hash">' + esc(V && V.combined ? V.combined : '계산 불가') + '</dd></dl></div>' +
        '<div class="card section"><h2>사전 포함 여부 확인</h2><p class="lead">한국어 단어를 입력하면 사전에 들어 있는지 확인합니다. 사전에 없는 단어의 탐지 한계를 확인할 때 쓰세요.</p>' +
        '<input id="dictSearch" class="text-input" type="text" autocomplete="off" placeholder="예: 바다"><div class="out" id="dictSearchOut">—</div></div>';
    }
    html += '<div class="card section"><h3>연구의 한계 (사전)</h3><ul class="reason">' +
      '<li>학습용 어휘의 빈도와 이름 통계의 빈도는 <b>실제 비밀번호에서의 사용 빈도와 같지 않습니다</b>. rank는 “자주 쓰이는 단어부터 시도한다”는 가정의 근사치입니다.</li>' +
      '<li>원본은 2003년 학습용 어휘 자료이므로 신조어·줄임말은 없고, 고유명사는 일부 지명(서울, 한강 등)만 들어 있습니다.</li>' +
      '<li>동사·형용사는 기본형(사랑하다)만 있어 활용형(사랑해)은 일부(사랑)만 탐지될 수 있습니다.</li>' +
      '<li>사전은 실험 전에 고정했으며, 실험 데이터를 보고 단어를 추가·삭제하지 않습니다. 바꿔야 하면 버전을 올리고 실험을 다시 합니다.</li></ul></div>';
    el.innerHTML = html;
    const sIn = $('dictSearch');
    if (sIn) sIn.addEventListener('input', function () {
      const w = this.value.trim();
      if (!w) { $('dictSearchOut').textContent = '—'; return; }
      const key = Hangul.korToEng(w).toLowerCase();
      const hit = D.byKey[key];
      $('dictSearchOut').innerHTML = hit
        ? '<span class="yes">포함</span> · ' + hit.map(function (h) { return esc(h.label + ' "' + h.word + '" · user_inputs ' + (h.rank || '중복') + '번째 · 원본 순위 ' + rk(h.freqRank)); }).join(' / ') + ' · <span class="mono">' + esc(Hangul.korToEng(w)) + '</span>'
        : '<span class="no">미포함</span> · <span class="mono">' + esc(Hangul.korToEng(w)) + '</span>' + (key.length < D.minKeyLength ? ' (최소 길이 미만)' : '');
    });
  }

  /* ---------- 8. 자가 검증 ---------- */
  async function runVerify() {
    $('verifyResult').innerHTML = '<p class="hint">검사 중…</p>';
    const res = await SelfTest.run(D, V);
    const t = new Date();
    $('verifyResult').innerHTML = '<div class="card" style="margin-top:20px">' + res.map(function (r) {
      return '<div class="check"><div class="st ' + r.status + '">' + { pass: '통과', fail: '실패', info: '참고' }[r.status] + '</div><div><div class="t">' + esc(r.title) + '</div><div class="d">' + esc(r.detail) + '</div></div></div>';
    }).join('') + '<p class="hint">실행 시각 ' + t.toLocaleString('ko-KR') + ' · ' + esc(navigator.userAgent.split(') ')[0] + ')') + '</p></div>';
  }

  /* ---------- 시작 ---------- */
  async function init() {
    initTabs();
    D = Dictionaries.build();
    D.dicts.forEach(function (d) { d.userCount = d.entries.length; });
    V = await Dictionaries.verify(D);
    const dictOk = V.per.every(function (p) { return p.ok !== false; });
    setPill('stDict', D.dicts.length ? (dictOk ? 'ok' : 'err') : 'err',
      D.dicts.length ? D.dicts.map(function (d) { return d.label + ' ' + d.entries.length.toLocaleString(); }).join(' · ') + (dictOk ? '' : ' (지문 불일치)') : '한국어 사전 없음');
    renderDict();

    const ex = ['gkfngkfn', 'tkfkdgo123', 'nhrjyqtm', 'sunshine'];
    $('singleExamples').innerHTML = '<span class="cap">예시</span>' + ex.map(function (e) { return '<button class="chip" data-v="' + esc(e) + '">' + esc(e) + '</button>'; }).join('');
    $('singleExamples').addEventListener('click', function (ev) { const v = ev.target.dataset && ev.target.dataset.v; if (v) { $('singleInput').value = v; runSingle(); } });
    $('singleBtn').addEventListener('click', runSingle);
    $('singleInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') runSingle(); });
    $('korIn').addEventListener('input', function () { $('korOut').textContent = Hangul.korToEng(this.value) || '—'; });
    $('engIn').addEventListener('input', function () { $('engOut').textContent = Hangul.engToKor(this.value) || '—'; });
    $('loadSample').addEventListener('click', function () { $('batchInput').value = SAMPLE; });
    $('runBatch').addEventListener('click', runBatch);
    $('downloadCsv').addEventListener('click', downloadCsv);
    $('clearBatch').addEventListener('click', function () {
      $('batchInput').value = ''; $('batchSummary').innerHTML = ''; $('batchTable').innerHTML = ''; lastRecords = []; $('downloadCsv').disabled = true;
    });
    $('runVerify').addEventListener('click', runVerify);

    checkFonts();
    loadZxcvbn(0).then(function (src) { setPill('stLib', 'ok', 'zxcvbn ' + ZXCVBN_VERSION + ' · ' + src); })
      .catch(function () { setPill('stLib', 'err', 'zxcvbn 로드 실패'); });
  }
  document.addEventListener('DOMContentLoaded', init);
})();

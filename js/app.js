/* =========================================================
 * app.js — 화면 동작 (탭, 단일 분석, 일괄 실험, 차트, CSV)
 * ========================================================= */
(function () {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };
  let DICT = null;          // 영문 자판으로 바꾼 사전
  let FINGERPRINT = '';     // 사전 SHA-256
  let lastRecords = [];     // 마지막 일괄 실험 결과 (CSV 용)

  /* ---------- 보안: 사용자가 입력한 글자를 HTML 로 해석하지 않도록 변환 (XSS 방지) ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtGuesses(g) {
    if (g < 1e6) return Math.round(g).toLocaleString('ko-KR');
    return Number(g).toExponential(2).replace('e+', ' × 10^');
  }
  const f2 = function (v) { return isNaN(v) ? '—' : v.toFixed(2); };
  const pct = function (v) { return isNaN(v) ? '—' : v.toFixed(1) + '%'; };

  /* ---------- 1. zxcvbn 불러오기 (실제 라이브러리, 버전 4.4.2 고정) ---------- */
  // 순서대로 시도: jsDelivr → cdnjs → 저장소 안의 vendor 폴더
  const SOURCES = [
    { url: 'https://cdn.jsdelivr.net/npm/zxcvbn@4.4.2/dist/zxcvbn.js', name: 'jsDelivr CDN' },
    { url: 'https://cdnjs.cloudflare.com/ajax/libs/zxcvbn/4.4.2/zxcvbn.js', name: 'cdnjs CDN' },
    { url: 'vendor/zxcvbn.js', name: '로컬 vendor 파일' }
  ];
  function loadZxcvbn(i) {
    return new Promise(function (resolve, reject) {
      if (typeof window.zxcvbn === 'function') return resolve('이미 로드됨');
      if (i >= SOURCES.length) return reject(new Error('모든 경로에서 zxcvbn 로드 실패'));
      const s = document.createElement('script');
      s.src = SOURCES[i].url;
      s.onload = function () {
        if (typeof window.zxcvbn === 'function') resolve(SOURCES[i].name);
        else loadZxcvbn(i + 1).then(resolve, reject);
      };
      s.onerror = function () { s.remove(); loadZxcvbn(i + 1).then(resolve, reject); };
      document.head.appendChild(s);
    });
  }

  function setStatus(cls, text) {
    const st = $('libStatus');
    st.className = 'status ' + cls;
    st.lastElementChild.textContent = text;
  }

  /* ---------- 2. 탭 전환 ---------- */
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

  /* ---------- 3. 단일 분석 ---------- */
  const EXAMPLES = ['tkfkdgo123', 'qlalfqjsgh!', 'dkssudgktpdy', 'anwlro99', 'xq7#Lm2p', 'sunshine12'];

  function methodCard(title, cls, r) {
    const bars = [0, 1, 2, 3].map(function (i) { return '<span class="' + (i < r.score ? 'on' : '') + '"></span>'; }).join('');
    const seq = r.sequence.map(function (m) {
      return '<span class="tok ' + (m.dictionary === 'user_inputs' ? 'ko' : '') + '"><code>' + esc(m.token) + '</code> · ' + esc(m.label) + '</span>';
    }).join('');
    return '<div class="card"><div class="method-title"><i class="swatch ' + cls + '"></i>' + title + '</div>' +
      '<div class="metric"><span>score (0~4)</span><b>' + r.score + '</b></div>' +
      '<div class="score-bar">' + bars + '</div>' +
      '<div class="metric"><span>guesses</span><b>' + fmtGuesses(r.guesses) + '</b></div>' +
      '<div class="metric"><span>guesses_log10</span><b>' + r.guesses_log10.toFixed(3) + '</b></div>' +
      '<div class="metric"><span>추정 해독 시간 (느린 해시, 초당 1만 회)</span><b>' + esc(r.crack_offline_slow) + '</b></div>' +
      '<div class="hint" style="margin-bottom:0">탐지 패턴 (zxcvbn sequence)</div><div class="seq">' + seq + '</div>' +
      (r.warning ? '<div class="warn">zxcvbn 경고: ' + esc(r.warning) + '</div>' : '') +
      '</div>';
  }

  function runSingle() {
    const text = $('singleInput').value;
    const out = $('singleResult');
    if (!text) { out.innerHTML = ''; return; }
    if (typeof window.zxcvbn !== 'function') { out.innerHTML = '<div class="card error">zxcvbn이 아직 로드되지 않았습니다.</div>'; return; }
    const rec = Evaluator.evaluate(text, DICT);
    const d = rec.improved.guesses_log10 - rec.base.guesses_log10;

    const det = rec.detected
      ? '<span class="badge yes">✔ 한국어 단어 패턴 탐지</span>'
      : '<span class="badge no">✖ 한국어 단어 패턴 미탐지</span>';
    const words = rec.koMatches.map(function (k) {
      return '<code>' + esc(k.token) + '</code> → <b>' + esc(k.korean) + '</b> (사전 ' + k.rank + '번째' + (k.reversed ? ', 역순' : '') + (k.l33t ? ', l33t' : '') + ')';
    }).join('<br>');

    out.innerHTML =
      '<div class="card"><div class="row wrap" style="justify-content:space-between">' + det +
      '<span class="muted">변화: score ' + rec.base.score + ' → ' + rec.improved.score +
      ', log10 ' + (d >= 0 ? '+' : '') + d.toFixed(3) + '</span></div>' +
      '<div class="grid2" style="margin-top:12px"><div><div class="hint" style="margin:0 0 4px">문자열 전체 역변환 (한글 조합)</div><div class="out">' + esc(rec.reverse) + '</div></div>' +
      '<div><div class="hint" style="margin:0 0 4px">탐지된 한국어 단어</div><div class="out" style="font-size:15px">' + (words || '<span class="muted">없음 — 사전에 없는 단어이거나 한국어 기반 문자열이 아닐 수 있습니다.</span>') + '</div></div></div></div>' +
      '<div class="grid2">' + methodCard('기존 방식 · zxcvbn(문자열)', 'sw-base', rec.base) +
      methodCard('개선 방식 · zxcvbn(문자열, 한국어 사전)', 'sw-imp', rec.improved) + '</div>';
  }

  /* ---------- 4. 일괄 실험 ---------- */
  const SAMPLE = [
    '# 예시 가상 문자열 (실제 비밀번호 아님). # 으로 시작하는 줄은 무시됩니다.',
    'xq7#Lm2p,무작위형', 'R9v!kT3w,무작위형', 'p4Zs@8nQ,무작위형', 'mW2^fJ7c,무작위형', '7Hn$eX1b,무작위형',
    'sunshine12,영어단어형', 'dragon2024!,영어단어형', 'ilovecat,영어단어형', 'football7,영어단어형', 'monkey123,영어단어형',
    'tkfkdgo123,한영변환형(사전포함)', 'qlalfqjsgh!,한영변환형(사전포함)', 'eogksalsrnr2026,한영변환형(사전포함)',
    'dkssudgktpdy,한영변환형(사전포함)', 'rhdiddl77,한영변환형(사전포함)', 'wjdqhqhdks!,한영변환형(사전포함)',
    'anwlro99,한영변환형(사전미포함)', 'ghfkddl#,한영변환형(사전미포함)', 'EjrqhRdl,한영변환형(사전미포함)',
    'goqkfkrl,한영변환형(사전미포함)', 'ehtjrhks1,한영변환형(사전미포함)'
  ].join('\n');

  function parseBatch(text) {
    const rows = [];
    text.split(/\r?\n/).forEach(function (line) {
      if (!line.trim() || line.trim().startsWith('#')) return;
      const sep = line.indexOf('\t') !== -1 ? '\t' : ',';
      const pos = line.lastIndexOf(sep);
      let str = line, group = '미분류';
      if (pos > 0) { str = line.slice(0, pos); group = line.slice(pos + 1).trim() || '미분류'; }
      if (str.length) rows.push({ text: str, group: group });
    });
    return rows;
  }

  function runBatch() {
    if (typeof window.zxcvbn !== 'function') { alert('zxcvbn이 아직 로드되지 않았습니다.'); return; }
    const rows = parseBatch($('batchInput').value);
    if (!rows.length) { $('batchSummary').innerHTML = '<div class="card empty">분석할 문자열이 없습니다.</div>'; return; }

    lastRecords = rows.map(function (row, i) {
      const r = Evaluator.evaluate(row.text, DICT);
      r.no = i + 1; r.group = row.group;
      return r;
    });
    const S = Evaluator.summarize(lastRecords);
    renderSummary(S);
    renderTable(lastRecords);
    $('downloadCsv').disabled = false;
  }

  function renderSummary(S) {
    const gainArr = lastRecords.map(function (r) { return r.improved.guesses_log10 - r.base.guesses_log10; });
    const posGain = lastRecords.filter(function (r) { return Evaluator.groupType(r.group) === 'positive'; })
      .map(function (r) { return r.improved.guesses_log10 - r.base.guesses_log10; });
    const avg = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : NaN; };

    const kpis =
      '<div class="grid4">' +
      kpi('분석 문자열 수', lastRecords.length + '개', '양성 ' + S.posN + ' · 음성 ' + S.negN + ' · 미분류 ' + (lastRecords.length - S.posN - S.negN)) +
      kpi('전체 탐지율', pct(S.detectionRate), S.posDet + ' / ' + S.posN + ' (양성 집단 기준)') +
      kpi('전체 오탐률', pct(S.falsePositiveRate), S.negDet + ' / ' + S.negN + ' (음성 집단 기준)') +
      kpi('양성 집단 평균 log10 변화', isNaN(avg(posGain)) ? '—' : avg(posGain).toFixed(2), '개선 − 기존 (음수 = 더 약하게 재평가)') +
      '</div>';

    const criteria = '<div class="criteria"><b>계산 기준</b> · 탐지 = 개선 방식 sequence에 <code>user_inputs</code> 사전 매칭이 1개 이상 · ' +
      '탐지율 = 양성(집단명에 ‘한영’ 포함) 중 탐지 수 ÷ 양성 수 · 오탐률 = 음성(그 외 집단) 중 탐지 수 ÷ 음성 수 · ‘미분류’ 제외 · ' +
      '사전 ' + esc(KoreanDictionary.META.version) + ' / SHA-256 ' + esc(FINGERPRINT.slice(0, 16)) + '…</div>';

    const groupRows = S.perGroup.map(function (g) {
      const label = g.type === 'positive' ? '탐지율' : g.type === 'negative' ? '오탐률' : '(제외)';
      return '<tr><td>' + esc(g.group) + '</td><td>' + (g.type === 'positive' ? '양성' : g.type === 'negative' ? '음성' : '미분류') + '</td>' +
        '<td class="num">' + g.n + '</td><td class="num">' + f2(g.baseScore) + '</td><td class="num">' + f2(g.impScore) + '</td>' +
        '<td class="num">' + f2(g.baseLog) + '</td><td class="num">' + f2(g.impLog) + '</td>' +
        '<td class="num">' + g.detected + '/' + g.n + '</td><td class="num">' + label + ' ' + pct(g.rate) + '</td></tr>';
    }).join('');

    $('batchSummary').innerHTML = kpis +
      '<div class="grid3">' +
      '<div class="card chart"><h3>집단별 평균 점수 (score)</h3><div id="chScore"></div></div>' +
      '<div class="card chart"><h3>집단별 평균 로그값 (guesses_log10)</h3><div id="chLog"></div></div>' +
      '<div class="card chart"><h3>집단별 한국어 패턴 탐지 비율 (개선 방식)</h3><div id="chRate"></div></div>' +
      '</div>' + criteria +
      '<div class="card" style="margin-top:16px"><h3>집단별 요약표</h3><div class="table-wrap"><table><thead><tr>' +
      '<th>집단</th><th>구분</th><th>n</th><th>기존 평균 score</th><th>개선 평균 score</th><th>기존 평균 log10</th><th>개선 평균 log10</th><th>탐지 수</th><th>탐지율/오탐률</th>' +
      '</tr></thead><tbody>' + groupRows + '</tbody></table></div></div>';

    const cats = S.perGroup.map(function (g) { return g.group; });
    const baseC = getComputedStyle(document.documentElement).getPropertyValue('--base').trim();
    const impC = getComputedStyle(document.documentElement).getPropertyValue('--improved').trim();
    Charts.groupedBar($('chScore'), {
      categories: cats, yMax: 4, yTicks: [0, 1, 2, 3, 4],
      series: [{ name: '기존 방식', color: baseC, values: S.perGroup.map(function (g) { return g.baseScore; }) },
               { name: '개선 방식', color: impC, values: S.perGroup.map(function (g) { return g.impScore; }) }]
    });
    const maxLog = Math.max.apply(null, S.perGroup.map(function (g) { return Math.max(g.baseLog, g.impLog); }));
    const yMax = Math.max(2, Math.ceil(maxLog / 2) * 2);
    Charts.groupedBar($('chLog'), {
      categories: cats, yMax: yMax, yTicks: [0, yMax / 2, yMax],
      series: [{ name: '기존 방식', color: baseC, values: S.perGroup.map(function (g) { return g.baseLog; }) },
               { name: '개선 방식', color: impC, values: S.perGroup.map(function (g) { return g.impLog; }) }]
    });
    Charts.groupedBar($('chRate'), {
      categories: cats, yMax: 100, yTicks: [0, 50, 100],
      format: function (v) { return v.toFixed(0) + '%'; },
      subLabels: S.perGroup.map(function (g) { return g.type === 'positive' ? '탐지율' : g.type === 'negative' ? '오탐률' : '계산 제외'; }),
      series: [{ name: '탐지 비율', color: impC, values: S.perGroup.map(function (g) { return g.type === 'none' ? NaN : g.rate; }) }]
    });
  }

  function kpi(k, v, s) { return '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>'; }

  function renderTable(records) {
    const rows = records.map(function (r) {
      const d = r.improved.guesses_log10 - r.base.guesses_log10;
      return '<tr><td class="num">' + r.no + '</td><td>' + esc(r.group) + '</td><td class="mono">' + esc(r.text) + '</td><td>' + esc(r.reverse) + '</td>' +
        '<td class="num">' + r.base.score + '</td><td class="num">' + r.improved.score + '</td>' +
        '<td class="num">' + r.base.guesses_log10.toFixed(2) + '</td><td class="num">' + r.improved.guesses_log10.toFixed(2) + '</td>' +
        '<td class="num ' + (d < 0 ? 'down' : '') + '">' + (d >= 0 ? '+' : '') + d.toFixed(2) + '</td>' +
        '<td>' + (r.detected ? '<span class="badge yes">✔ 탐지</span>' : '<span class="badge no">✖</span>') + '</td>' +
        '<td>' + r.koMatches.map(function (k) { return esc(k.token) + '→' + esc(k.korean); }).join(', ') + '</td>' +
        '<td style="font-size:12px">' + esc(patterns(r.base)) + '</td><td style="font-size:12px">' + esc(patterns(r.improved)) + '</td></tr>';
    }).join('');
    $('batchTable').innerHTML = '<div class="card"><h3>문자열별 결과</h3><div class="table-wrap"><table><thead><tr>' +
      '<th>#</th><th>집단</th><th>문자열</th><th>역변환</th><th>기존 score</th><th>개선 score</th><th>기존 log10</th><th>개선 log10</th><th>log10 변화</th><th>탐지</th><th>탐지 단어</th><th>기존 패턴</th><th>개선 패턴</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  function patterns(r) { return r.sequence.map(function (m) { return m.token + '[' + m.label + ']'; }).join(' + '); }

  /* ---------- 5. CSV 다운로드 (브라우저 안에서 파일 생성, 서버 전송 없음) ---------- */
  function csvCell(v) {
    let s = String(v === undefined || v === null ? '' : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;            // 엑셀 수식 실행(CSV 인젝션) 방지
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function downloadCsv() {
    if (!lastRecords.length) return;
    const header = ['번호', '집단', '구분', '문자열', '역변환', '기존_score', '기존_guesses', '기존_guesses_log10', '기존_패턴',
      '개선_score', '개선_guesses', '개선_guesses_log10', '개선_패턴', 'log10_변화', '한국어패턴_탐지', '탐지_단어', '사전버전', '사전_SHA256'];
    const lines = [header.map(csvCell).join(',')];
    lastRecords.forEach(function (r) {
      const t = Evaluator.groupType(r.group);
      lines.push([r.no, r.group, t === 'positive' ? '양성' : t === 'negative' ? '음성' : '미분류', r.text, r.reverse,
        r.base.score, r.base.guesses, r.base.guesses_log10, patterns(r.base),
        r.improved.score, r.improved.guesses, r.improved.guesses_log10, patterns(r.improved),
        (r.improved.guesses_log10 - r.base.guesses_log10).toFixed(6), r.detected ? 'Y' : 'N',
        r.koMatches.map(function (k) { return k.token + '→' + k.korean; }).join(' / '),
        KoreanDictionary.META.version, FINGERPRINT].map(csvCell).join(','));
    });
    // 맨 앞 ﻿(BOM)는 엑셀에서 한글이 깨지지 않게 해 줌
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'k-password-lab_results_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  /* ---------- 6. 사전 탭 ---------- */
  function renderDict() {
    const M = KoreanDictionary.META;
    $('dictMeta').innerHTML =
      '<div>사전 이름</div><div>' + esc(M.name) + '</div>' +
      '<div>버전 / 고정일</div><div>' + esc(M.version) + ' / ' + esc(M.fixedDate) + '</div>' +
      '<div>원본 단어 수</div><div>' + KoreanDictionary.WORDS.length + '개</div>' +
      '<div>user_inputs 항목 수</div><div>' + DICT.entries.length + '개 (영문 변환 ' + M.minKeyLength + '자 미만 제외 ' + DICT.excluded.length + '개)</div>' +
      '<div>SHA-256 지문</div><div class="hash" id="fp">계산 중…</div>';
    $('dictTable').innerHTML = '<div class="table-wrap"><table><thead><tr><th>rank</th><th>한국어 단어</th><th>영문 자판 문자열 (user_inputs)</th></tr></thead><tbody>' +
      DICT.entries.map(function (e) { return '<tr><td class="num">' + e.rank + '</td><td>' + esc(e.kor) + '</td><td class="mono">' + esc(e.key) + '</td></tr>'; }).join('') +
      '</tbody></table></div>';
    Evaluator.dictionaryFingerprint().then(function (h) { FINGERPRINT = h; $('fp').textContent = h; });
  }

  /* ---------- 7. 변환기 탭 ---------- */
  function initConverter() {
    $('korIn').addEventListener('input', function () { $('korOut').textContent = Hangul.korToEng(this.value) || '—'; });
    $('engIn').addEventListener('input', function () { $('engOut').textContent = Hangul.engToKor(this.value) || '—'; });
  }

  /* ---------- 시작 ---------- */
  function init() {
    DICT = Evaluator.buildDictionary();
    initTabs();
    initConverter();
    renderDict();

    $('singleExamples').innerHTML = EXAMPLES.map(function (e) { return '<span class="chip" data-v="' + esc(e) + '">' + esc(e) + '</span>'; }).join('');
    $('singleExamples').addEventListener('click', function (ev) {
      const v = ev.target.dataset && ev.target.dataset.v;
      if (v) { $('singleInput').value = v; runSingle(); }
    });
    $('singleBtn').addEventListener('click', runSingle);
    $('singleInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') runSingle(); });

    $('loadSample').addEventListener('click', function () { $('batchInput').value = SAMPLE; });
    $('runBatch').addEventListener('click', runBatch);
    $('downloadCsv').addEventListener('click', downloadCsv);
    $('clearBatch').addEventListener('click', function () {
      $('batchInput').value = ''; $('batchSummary').innerHTML = ''; $('batchTable').innerHTML = '';
      lastRecords = []; $('downloadCsv').disabled = true;
    });

    loadZxcvbn(0).then(function (src) {
      setStatus('ok', 'zxcvbn 4.4.2 로드 완료 · ' + src);
    }).catch(function () {
      setStatus('err', 'zxcvbn 로드 실패 — 인터넷 연결 또는 vendor/zxcvbn.js 확인');
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();

/* =========================================================
 * evaluator.js — 기존 방식 vs 개선 방식 평가 엔진 (v2.0)
 * ---------------------------------------------------------
 *  기존 방식 : zxcvbn(문자열)
 *  개선 방식 : zxcvbn(문자열, user_inputs = 고정 한국어 사전의 영문 자판 문자열)
 *  → 같은 zxcvbn 함수(같은 버전)를 쓰고, 다른 점은 user_inputs 하나뿐입니다.
 *
 * 한국어 패턴은 두 단계로 구분합니다.
 *  ① 후보(candidate): 문자열 안에 사전 단어의 영문 자판 문자열이 "들어 있기만" 한 것
 *  ② 최종 반영(final): zxcvbn이 추측 횟수를 계산할 때 실제로 고른 분해(sequence)에
 *     한국어 사전 조각이 쓰인 것. repeat(반복) 패턴 안쪽(base_matches)까지 재귀적으로 확인
 *
 * 이 파일은 점수·추측 횟수를 직접 만들거나 고치지 않습니다. 모두 zxcvbn이 계산한 값입니다.
 * 한글 역변환이 된다는 사실만으로는 탐지하지 않습니다(사전 일치가 있어야 탐지).
 * ========================================================= */
(function (global) {
  'use strict';
  const H = global.Hangul;

  const PATTERN_KO = {
    dictionary: '사전 단어', spatial: '자판 배열', repeat: '반복', sequence: '연속 문자',
    regex: '연도 규칙', date: '날짜', bruteforce: '무작위 조합'
  };
  const DICT_KO = {
    passwords: '유출 비밀번호 목록', english_wikipedia: '영어 단어', female_names: '영어 이름(여)',
    male_names: '영어 이름(남)', surnames: '영어 성씨', us_tv_and_film: '영화·TV 단어', user_inputs: '한국어 추가 사전'
  };

  /* ---------- 1. 후보 탐색: 사전 키가 문자열 안에 들어 있는가 ---------- */
  // zxcvbn 사전 탐색과 같은 방식: 소문자로 바꾼 뒤 모든 부분 문자열(i~j)을 사전에서 찾음. 역순도 확인.
  function findCandidates(text, D) {
    const lower = text.toLowerCase();
    const out = [];
    const scan = function (s, reversed) {
      for (let i = 0; i < s.length; i++) {
        for (let j = i + D.minKeyLength; j <= s.length; j++) {
          const sub = s.slice(i, j);
          const hit = D.byKey[sub];
          if (!hit) continue;
          const start = reversed ? s.length - j : i;
          out.push({ i: start, j: start + sub.length - 1, token: text.substr(start, sub.length), key: sub,
                     reversed: reversed, sources: hit });
        }
      }
    };
    scan(lower, false);
    scan(lower.split('').reverse().join(''), true);
    return out;
  }

  /* ---------- 2. 최종 반영 탐색: sequence와 repeat 내부를 재귀적으로 ---------- */
  function findFinal(sequence, D, offset, inRepeat, out) {
    sequence.forEach(function (m) {
      if (m.pattern === 'dictionary' && m.dictionary_name === 'user_inputs') {
        out.push({ token: m.token, key: m.matched_word, rank: m.rank, guesses: m.guesses,
                   i: m.i + offset, reversed: !!m.reversed, l33t: !!m.l33t, viaRepeat: inRepeat,
                   sources: D.byKey[m.matched_word] || [] });
      }
      if (m.pattern === 'repeat' && m.base_matches) {
        // 반복 패턴은 base_token(반복 단위)을 따로 분석한 결과를 base_matches에 담고 있음
        findFinal(m.base_matches, D, m.i, true, out);
      }
    });
    return out;
  }

  /* ---------- 3. zxcvbn 패턴을 사람이 읽기 쉽게 (반복 내부 포함) ---------- */
  function describe(m) {
    let label = PATTERN_KO[m.pattern] || m.pattern;
    if (m.pattern === 'dictionary') {
      label = DICT_KO[m.dictionary_name] || m.dictionary_name;
      if (m.reversed) label += ' · 역순';
      if (m.l33t) label += ' · l33t';
    }
    const d = { pattern: m.pattern, dictionary: m.dictionary_name || '', label: label, token: m.token,
                guesses_log10: m.guesses_log10, isKorean: m.dictionary_name === 'user_inputs' };
    if (m.pattern === 'repeat') {
      d.label = '반복 ×' + m.repeat_count;
      d.baseToken = m.base_token;
      d.children = (m.base_matches || []).map(describe);
      d.isKorean = d.children.some(function (c) { return c.isKorean; });
    }
    return d;
  }
  function patternText(list) {
    return list.map(function (d) {
      return d.token + '[' + d.label + (d.children ? ': ' + patternText(d.children) : '') + ']';
    }).join(' + ');
  }

  function pick(r) {
    return {
      score: r.score, guesses: r.guesses, guesses_log10: r.guesses_log10,
      crack: r.crack_times_display.offline_slow_hashing_1e4_per_second,
      warning: r.feedback.warning,
      sequence: r.sequence.map(describe)
    };
  }

  /* ---------- 4. 문자열 하나 평가 ---------- */
  function evaluate(text, D) {
    if (typeof global.zxcvbn !== 'function') throw new Error('zxcvbn 라이브러리가 로드되지 않았습니다.');
    const baseRaw = global.zxcvbn(text);                    // 기존 방식
    const impRaw = global.zxcvbn(text, D.userInputs);       // 개선 방식 (추가 사전만 다름)

    const candidates = findCandidates(text, D);
    const finals = findFinal(impRaw.sequence, D, 0, false, []);
    const cats = function (arr) {
      const s = {};
      arr.forEach(function (x) { (x.sources || []).forEach(function (src) { s[src.dict] = true; }); });
      return s;
    };

    const rec = {
      text: text,
      reverse: H.engToKor(text),
      base: pick(baseRaw),
      improved: pick(impRaw),
      candidates: candidates,
      finals: finals,
      candidateDetected: candidates.length > 0,
      finalDetected: finals.length > 0,
      candidateCats: cats(candidates),
      finalCats: cats(finals)
    };
    rec.reason = explain(rec);
    return rec;
  }

  /* ---------- 5. 결과가 달라진(또는 같은) 이유를 사실 그대로 설명 ---------- */
  function wordOf(x) { return (x.sources[0] ? x.sources[0].word : H.engToKor(x.key)); }
  function catOf(x) { return x.sources[0] ? x.sources[0].label : '한국어 사전'; }

  function explain(r) {
    const lines = [];
    const dLog = r.improved.guesses_log10 - r.base.guesses_log10;
    if (!r.candidateDetected && !r.finalDetected) {
      lines.push('한국어 추가 사전에서 일치하는 후보가 없습니다. 두 방식의 입력 조건이 사실상 같아 결과도 같습니다.');
      lines.push('한글 역변환 결과는 참고용이며, 역변환이 된다는 사실만으로는 한국어 패턴으로 판정하지 않습니다.');
    } else if (!r.finalDetected) {
      lines.push('한국어 사전 후보 ' + r.candidates.length + '개(' + uniq(r.candidates.map(function (c) { return c.token + '→' + wordOf(c); })).join(', ') +
        ')가 문자열 안에 있지만, zxcvbn은 다른 분해가 더 적은 추측 횟수를 준다고 판단해 최종 계산에 사용하지 않았습니다.');
    } else {
      r.finals.forEach(function (f) {
        lines.push('"' + f.token + '"을(를) ' + catOf(f) + ' "' + wordOf(f) + '"(user_inputs ' + f.rank + '번째)로 해석했습니다' +
          (f.viaRepeat ? ' — 반복 패턴의 반복 단위 안에서 발견되어 반복 전체의 추측 횟수에 반영' : '') +
          (f.reversed ? ' (거꾸로 입력)' : '') + '.');
      });
      lines.push('그 결과 zxcvbn이 계산한 log10(guesses)가 ' + r.base.guesses_log10.toFixed(2) + ' → ' +
        r.improved.guesses_log10.toFixed(2) + ' (' + (dLog >= 0 ? '+' : '') + dLog.toFixed(2) + '), score가 ' +
        r.base.score + ' → ' + r.improved.score + '로 바뀌었습니다.');
    }
    if (Math.abs(dLog) > 1e-9) {
      lines.push('※ 점수 하락은 "추가 사전 순위를 아는 공격자"라는 zxcvbn의 가정 아래 추정치가 달라졌다는 뜻이며, 실제 보안 평가가 더 정확해졌다는 증거는 아닙니다.');
    }
    return lines;
  }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }

  /* ---------- 6. 정답 라벨 ---------- */
  // KO(한국어 기반) / NON(비한국어) — 실험 전에 사람이 정해 둔 값. 그 외는 미분류(통계 제외)
  function normLabel(v) {
    const s = String(v || '').trim().toUpperCase();
    if (['KO', 'KOR', '한국어', '한국어기반', 'Y', '1', 'POS', '양성'].indexOf(s) !== -1) return 'KO';
    if (['NON', 'NO', '비한국어', 'N', '0', 'NEG', '음성'].indexOf(s) !== -1) return 'NON';
    return '';
  }

  /* ---------- 7. 통계 ---------- */
  function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : NaN; }
  function rate(arr, key) { return arr.length ? arr.filter(function (r) { return r[key]; }).length / arr.length * 100 : NaN; }
  function cnt(arr, key) { return arr.filter(function (r) { return r[key]; }).length; }

  function summarize(records) {
    const groups = [];
    const map = {};
    records.forEach(function (r) { if (!map[r.group]) { map[r.group] = []; groups.push(r.group); } map[r.group].push(r); });
    const perGroup = groups.map(function (g) {
      const rs = map[g];
      const labels = uniq(rs.map(function (r) { return r.label || '미분류'; }));
      return {
        group: g, n: rs.length, labels: labels.join('/'),
        baseScore: mean(rs.map(function (r) { return r.base.score; })),
        impScore: mean(rs.map(function (r) { return r.improved.score; })),
        baseLog: mean(rs.map(function (r) { return r.base.guesses_log10; })),
        impLog: mean(rs.map(function (r) { return r.improved.guesses_log10; })),
        cand: cnt(rs, 'candidateDetected'), fin: cnt(rs, 'finalDetected'),
        candRate: rate(rs, 'candidateDetected'), finRate: rate(rs, 'finalDetected')
      };
    });
    const ko = records.filter(function (r) { return r.label === 'KO'; });
    const non = records.filter(function (r) { return r.label === 'NON'; });
    return {
      perGroup: perGroup,
      koN: ko.length, nonN: non.length, unlabeled: records.length - ko.length - non.length,
      det: { cand: cnt(ko, 'candidateDetected'), fin: cnt(ko, 'finalDetected'),
             candRate: rate(ko, 'candidateDetected'), finRate: rate(ko, 'finalDetected') },
      fp: { cand: cnt(non, 'candidateDetected'), fin: cnt(non, 'finalDetected'),
            candRate: rate(non, 'candidateDetected'), finRate: rate(non, 'finalDetected') }
    };
  }

  global.Evaluator = {
    evaluate: evaluate, summarize: summarize, normLabel: normLabel,
    findCandidates: findCandidates, findFinal: findFinal, patternText: patternText
  };
})(typeof window !== 'undefined' ? window : globalThis);

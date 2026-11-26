/* =========================================================
 * evaluator.js — 기존 방식 vs 개선 방식 평가 엔진
 * ---------------------------------------------------------
 *  기존 방식 : zxcvbn(문자열)
 *  개선 방식 : zxcvbn(문자열, 한국어사전을_영문자판으로_바꾼_목록)
 *              → zxcvbn 의 user_inputs 기능 사용
 * 이 파일은 점수를 직접 만들지 않습니다. 모든 score·guesses·guesses_log10 은
 * zxcvbn 이 계산한 값을 그대로 옮겨 담기만 합니다.
 * ========================================================= */
(function (global) {
  'use strict';

  const H = global.Hangul;
  const D = global.KoreanDictionary;

  /* ---------- 1. 사전 준비: 한국어 단어 → 영문 자판 문자열 ---------- */
  function buildDictionary() {
    const entries = [];          // 실제 user_inputs 로 넘길 항목
    const excluded = [];         // 길이 기준 미달로 뺀 단어
    const byKey = {};            // 소문자 키 → 한국어 단어들 (역변환 표시용)

    D.WORDS.forEach(function (kor) {
      const key = H.korToEng(kor);
      const lower = key.toLowerCase();           // zxcvbn 은 대소문자를 무시하고 비교함
      if (key.length < D.META.minKeyLength) { excluded.push({ kor: kor, key: key }); return; }
      if (byKey[lower]) { byKey[lower].push(kor); return; }   // 같은 키(중복)는 한 번만 넣음
      byKey[lower] = [kor];
      entries.push({ kor: kor, key: key, rank: entries.length + 1 });
    });

    return {
      entries: entries,
      excluded: excluded,
      byKey: byKey,
      userInputs: entries.map(function (e) { return e.key; })
    };
  }

  /* ---------- 2. 사전 지문(SHA-256) : 사전이 바뀌지 않았음을 증명 ---------- */
  async function dictionaryFingerprint() {
    const text = JSON.stringify({ meta: D.META, words: D.WORDS });
    if (!(global.crypto && global.crypto.subtle)) return '(이 환경에서는 해시 계산 불가 — GitHub Pages(https)에서 확인하세요)';
    const buf = await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  /* ---------- 3. zxcvbn 이 찾은 패턴을 사람이 읽을 수 있게 ---------- */
  const PATTERN_KO = {
    dictionary: '사전단어', spatial: '자판배열', repeat: '반복', sequence: '연속문자',
    regex: '규칙(연도 등)', date: '날짜', bruteforce: '무작위 대입'
  };
  const DICT_KO = {
    passwords: '유출 비밀번호', english_wikipedia: '영어 위키백과', female_names: '여성 이름',
    male_names: '남성 이름', surnames: '성씨', us_tv_and_film: '영화·TV', user_inputs: '한국어 사전(user_inputs)'
  };

  function describeMatch(m) {
    let label = PATTERN_KO[m.pattern] || m.pattern;
    if (m.pattern === 'dictionary') {
      label += '·' + (DICT_KO[m.dictionary_name] || m.dictionary_name);
      if (m.l33t) label += '·l33t';
      if (m.reversed) label += '·역순';
    }
    return { pattern: m.pattern, dictionary: m.dictionary_name || '', label: label, token: m.token,
             guesses: m.guesses, guesses_log10: m.guesses_log10 };
  }

  /* ---------- 4. 문자열 하나 평가 ---------- */
  function evaluate(text, dict) {
    if (typeof global.zxcvbn !== 'function') throw new Error('zxcvbn 라이브러리가 로드되지 않았습니다.');

    const base = global.zxcvbn(text);                    // 기존 방식
    const improved = global.zxcvbn(text, dict.userInputs); // 개선 방식

    // 개선 방식의 "최종 분해 결과(sequence)"에 한국어 사전 매칭이 들어 있으면 탐지로 판정
    const koMatches = improved.sequence
      .filter(function (m) { return m.pattern === 'dictionary' && m.dictionary_name === 'user_inputs'; })
      .map(function (m) {
        return { token: m.token, key: m.matched_word, rank: m.rank,
                 korean: (dict.byKey[m.matched_word] || [H.engToKor(m.matched_word)]).join('/'),
                 reversed: !!m.reversed, l33t: !!m.l33t };
      });

    return {
      text: text,
      reverse: H.engToKor(text),                 // 문자열 전체를 한글로 역변환
      base: pick(base),
      improved: pick(improved),
      detected: koMatches.length > 0,
      koMatches: koMatches
    };
  }

  function pick(r) {
    return {
      score: r.score,
      guesses: r.guesses,
      guesses_log10: r.guesses_log10,
      crack_offline_slow: r.crack_times_display.offline_slow_hashing_1e4_per_second,
      warning: r.feedback.warning,
      sequence: r.sequence.map(describeMatch)
    };
  }

  /* ---------- 5. 집단 판정 규칙 ---------- */
  // 집단 이름에 '한영'이 들어가면 실제로 한국어를 영문 자판으로 친 문자열(양성)
  // '미분류'는 계산에서 제외, 나머지는 한국어 기반이 아닌 문자열(음성)
  function groupType(group) {
    if (!group || group === '미분류') return 'none';
    return group.indexOf('한영') !== -1 ? 'positive' : 'negative';
  }

  /* ---------- 6. 집단별 통계 ---------- */
  function mean(arr) { return arr.length ? arr.reduce(function (a, b) { return a + b; }, 0) / arr.length : NaN; }

  function summarize(records) {
    const groups = [];
    const map = {};
    records.forEach(function (r) {
      if (!map[r.group]) { map[r.group] = []; groups.push(r.group); }
      map[r.group].push(r);
    });

    const perGroup = groups.map(function (g) {
      const rs = map[g];
      const det = rs.filter(function (r) { return r.detected; }).length;
      return {
        group: g,
        type: groupType(g),
        n: rs.length,
        baseScore: mean(rs.map(function (r) { return r.base.score; })),
        impScore: mean(rs.map(function (r) { return r.improved.score; })),
        baseLog: mean(rs.map(function (r) { return r.base.guesses_log10; })),
        impLog: mean(rs.map(function (r) { return r.improved.guesses_log10; })),
        detected: det,
        rate: det / rs.length * 100
      };
    });

    const pos = records.filter(function (r) { return groupType(r.group) === 'positive'; });
    const neg = records.filter(function (r) { return groupType(r.group) === 'negative'; });
    const posDet = pos.filter(function (r) { return r.detected; }).length;
    const negDet = neg.filter(function (r) { return r.detected; }).length;

    return {
      perGroup: perGroup,
      posN: pos.length, posDet: posDet, detectionRate: pos.length ? posDet / pos.length * 100 : NaN,
      negN: neg.length, negDet: negDet, falsePositiveRate: neg.length ? negDet / neg.length * 100 : NaN
    };
  }

  global.Evaluator = {
    buildDictionary: buildDictionary,
    dictionaryFingerprint: dictionaryFingerprint,
    evaluate: evaluate,
    summarize: summarize,
    groupType: groupType
  };
})(typeof window !== 'undefined' ? window : globalThis);

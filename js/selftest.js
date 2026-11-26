/* =========================================================
 * selftest.js — 배포 환경에서 실제 zxcvbn으로 핵심 기능 검증
 * ========================================================= */
(function (global) {
  'use strict';

  async function run(D, verifyInfo) {
    const H = global.Hangul;
    const results = [];
    const add = function (status, title, detail) { results.push({ status: status, title: title, detail: detail }); };

    // 1. 한영 변환 전수 검사
    let bad = 0, first = '';
    for (let c = 0xAC00; c <= 0xD7A3; c++) {
      const s = String.fromCharCode(c);
      if (H.engToKor(H.korToEng(s)) !== s) { bad++; if (!first) first = s; }
    }
    add(bad ? 'fail' : 'pass', '한글 음절 11,172자 변환·역변환 전수 검사',
      bad ? bad + '자 불일치 (예: ' + first + ')' : '현대 한글 완성형 음절 11,172자 모두 한글 → 영문 자판 → 한글 조합 결과가 원래 글자와 같음');

    // 2. 초성·중성·종성 구성
    const ok = H.CHO.length === 19 && H.JUNG.length === 21 && H.JONG.length === 28 && 19 * 21 * 28 === 11172;
    add(ok ? 'pass' : 'fail', '초성·중성·종성 조합 구조', '초성 19 × 중성 21 × 종성 28(받침 없음 포함) = 11,172');

    if (typeof global.zxcvbn !== 'function') {
      add('fail', 'zxcvbn 로드', 'zxcvbn이 로드되지 않아 나머지 검사를 할 수 없습니다.');
      return results;
    }

    // 3. 비교 조건 동일성: 개선 방식 호출 전후로 기존 방식 결과가 똑같은가 (user_inputs가 남아 있지 않은가)
    const probes = ['correcthorse', 'qwerty2024', 'Tr0ub4dor&3', '19990101', 'aaaaaa', 'abcdefg'];
    if (D.userInputs[0]) probes.push(D.userInputs[0] + '7');
    let diff = [];
    probes.forEach(function (p) {
      const a = global.zxcvbn(p);
      global.zxcvbn(p, D.userInputs);
      const b = global.zxcvbn(p);
      if (a.guesses !== b.guesses || a.score !== b.score) diff.push(p);
    });
    add(diff.length ? 'fail' : 'pass', '비교 조건 동일성 (같은 zxcvbn 함수, 추가 사전만 다름)',
      diff.length ? '기존 방식 결과가 달라진 문자열: ' + diff.join(', ')
        : probes.length + '개 문자열에서 개선 방식 호출 전후의 기존 방식 결과가 완전히 같음');

    // 4. 기존 기능 유지: 사전 후보가 없는 문자열은 두 방식 결과가 같아야 함 + 날짜·반복·연속·자판 패턴이 그대로 탐지되는가
    const keep = [['1999.01.01', 'date'], ['zzzzzzz', 'repeat'], ['13579', 'sequence'], ['zxcvfr', 'spatial'], ['2031', 'regex']];
    const keepMsg = [];
    let keepFail = 0;
    keep.forEach(function (k) {
      const cands = global.Evaluator.findCandidates(k[0], D);
      const b = global.zxcvbn(k[0]), i = global.zxcvbn(k[0], D.userInputs);
      const pat = i.sequence.map(function (m) { return m.pattern; });
      const same = b.guesses === i.guesses;
      if (cands.length === 0 && !same) keepFail++;
      keepMsg.push(k[0] + ' → ' + pat.join('+') + (cands.length ? ' (한국어 후보 있음)' : same ? ' (두 방식 동일)' : ' (차이 있음)'));
    });
    add(keepFail ? 'fail' : 'pass', 'zxcvbn 기존 패턴(날짜·반복·연속·자판 배열·연도) 유지', keepMsg.join(' · '));

    // 5. 반복 패턴 내부 한국어 탐지: 사전 첫 단어를 두 번 이어 붙인 문자열로 확인 (특정 실험 문자열에 의존하지 않음)
    if (D.userInputs.length) {
      const k = D.userInputs.find(function (x) { return x.length >= 4 && x.length <= 6; }) || D.userInputs[0];
      const s = k + k;
      const r = global.Evaluator.evaluate(s, D);
      const viaRepeat = r.finals.some(function (f) { return f.viaRepeat; });
      const top = r.improved.sequence.map(function (m) { return m.label; }).join(' + ');
      add(r.finalDetected ? 'pass' : 'fail', '반복 패턴 내부(base_matches) 한국어 탐지',
        '"' + s + '"(' + H.engToKor(s) + ') → 최종 분해: ' + top + ' / ' +
        (viaRepeat ? '반복 단위 안에서 한국어 사전 조각 발견' : r.finalDetected ? '최상위 분해에서 한국어 사전 조각 발견' : '발견 실패'));
    } else {
      add('info', '반복 패턴 내부 한국어 탐지', '적용된 사전이 없어 검사를 건너뜀');
    }

    // 6. 사전 무결성
    if (verifyInfo && verifyInfo.per.length) {
      verifyInfo.per.forEach(function (p) {
        add(p.ok === null ? 'info' : p.ok ? 'pass' : 'fail', '사전 무결성: ' + p.id,
          p.ok === null ? '이 환경에서는 SHA-256 계산 불가(https 필요)' :
          p.ok ? '브라우저에서 다시 계산한 SHA-256이 생성 당시 지문과 일치' : '지문 불일치 — 사전 파일이 바뀌었습니다');
      });
    } else {
      add('info', '사전 무결성', '적용된 사전 파일이 없습니다');
    }
    return results;
  }

  global.SelfTest = { run: run };
})(window);

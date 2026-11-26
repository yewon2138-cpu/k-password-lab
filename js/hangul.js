/* =========================================================
 * hangul.js — 두벌식 한영 자판 변환 + 한글 조합 모듈
 * ---------------------------------------------------------
 *  korToEng("사랑해")   → "tkfkdgo"   (한글 → 영문 자판 입력)
 *  engToKor("tkfkdgo")  → "사랑해"    (영문 자판 입력 → 한글 조합)
 * 외부 라이브러리 없이 유니코드 계산만으로 동작합니다.
 * ========================================================= */
(function (global) {
  'use strict';

  // 1) 두벌식 자판: 영문 키 → 한글 자모
  const KEY_TO_JAMO = {
    q: 'ㅂ', w: 'ㅈ', e: 'ㄷ', r: 'ㄱ', t: 'ㅅ', y: 'ㅛ', u: 'ㅕ', i: 'ㅑ', o: 'ㅐ', p: 'ㅔ',
    a: 'ㅁ', s: 'ㄴ', d: 'ㅇ', f: 'ㄹ', g: 'ㅎ', h: 'ㅗ', j: 'ㅓ', k: 'ㅏ', l: 'ㅣ',
    z: 'ㅋ', x: 'ㅌ', c: 'ㅊ', v: 'ㅍ', b: 'ㅠ', n: 'ㅜ', m: 'ㅡ',
    // Shift 를 누르면 쌍자음·ㅒ·ㅖ 가 입력되는 키
    Q: 'ㅃ', W: 'ㅉ', E: 'ㄸ', R: 'ㄲ', T: 'ㅆ', O: 'ㅒ', P: 'ㅖ'
  };

  // 2) 반대 방향: 자모 → 영문 키
  const JAMO_TO_KEY = {};
  Object.keys(KEY_TO_JAMO).forEach(function (k) { JAMO_TO_KEY[KEY_TO_JAMO[k]] = k; });

  // 3) 유니코드 한글 음절 = 0xAC00 + (초성×21 + 중성)×28 + 종성
  const CHO  = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
  const JUNG = ['ㅏ','ㅐ','ㅑ','ㅒ','ㅓ','ㅔ','ㅕ','ㅖ','ㅗ','ㅘ','ㅙ','ㅚ','ㅛ','ㅜ','ㅝ','ㅞ','ㅟ','ㅠ','ㅡ','ㅢ','ㅣ'];
  const JONG = ['','ㄱ','ㄲ','ㄳ','ㄴ','ㄵ','ㄶ','ㄷ','ㄹ','ㄺ','ㄻ','ㄼ','ㄽ','ㄾ','ㄿ','ㅀ','ㅁ','ㅂ','ㅄ','ㅅ','ㅆ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];

  // 4) 겹모음·겹받침: 두 자모가 합쳐지는 규칙
  const VOWEL_COMBO = { 'ㅗㅏ':'ㅘ','ㅗㅐ':'ㅙ','ㅗㅣ':'ㅚ','ㅜㅓ':'ㅝ','ㅜㅔ':'ㅞ','ㅜㅣ':'ㅟ','ㅡㅣ':'ㅢ' };
  const JONG_COMBO  = { 'ㄱㅅ':'ㄳ','ㄴㅈ':'ㄵ','ㄴㅎ':'ㄶ','ㄹㄱ':'ㄺ','ㄹㅁ':'ㄻ','ㄹㅂ':'ㄼ',
                        'ㄹㅅ':'ㄽ','ㄹㅌ':'ㄾ','ㄹㅍ':'ㄿ','ㄹㅎ':'ㅀ','ㅂㅅ':'ㅄ' };
  // 합쳐진 자모를 다시 나누는 표
  const SPLIT = {};
  Object.keys(VOWEL_COMBO).forEach(function (k) { SPLIT[VOWEL_COMBO[k]] = [k[0], k[1]]; });
  Object.keys(JONG_COMBO).forEach(function (k) { SPLIT[JONG_COMBO[k]] = [k[0], k[1]]; });

  const isVowel = function (j) { return JUNG.indexOf(j) !== -1; };
  const isConsonant = function (j) { return CHO.indexOf(j) !== -1 || JONG.indexOf(j) > 0; };

  /* ---------------- 한글 → 영문 자판 ---------------- */
  function jamoToKeys(j) {
    if (JAMO_TO_KEY[j]) return JAMO_TO_KEY[j];
    if (SPLIT[j]) return JAMO_TO_KEY[SPLIT[j][0]] + JAMO_TO_KEY[SPLIT[j][1]];
    return j; // 자판에 없는 글자는 그대로 둔다
  }

  function korToEng(text) {
    let out = '';
    for (const ch of String(text)) {
      const code = ch.charCodeAt(0);
      if (code >= 0xAC00 && code <= 0xD7A3) {          // 완성형 음절이면 분해
        const s = code - 0xAC00;
        const cho = Math.floor(s / 588);
        const jung = Math.floor((s % 588) / 28);
        const jong = s % 28;
        out += jamoToKeys(CHO[cho]) + jamoToKeys(JUNG[jung]) + (jong ? jamoToKeys(JONG[jong]) : '');
      } else {
        out += jamoToKeys(ch);                          // 낱자모(ㅋㅋ 등)·영문·숫자
      }
    }
    return out;
  }

  /* ---------------- 영문 자판 → 한글 조합 (오토마타) ---------------- */
  function engToKor(text) {
    let out = '';
    let cho = '', jung = '', jong = '';   // 지금 조합 중인 글자

    function flush() {                    // 조합 중인 글자를 확정해 출력
      if (cho && jung) {
        out += String.fromCharCode(0xAC00 + (CHO.indexOf(cho) * 21 + JUNG.indexOf(jung)) * 28 + JONG.indexOf(jong));
      } else {
        out += cho + jung + jong;         // 완성되지 못한 낱자모
      }
      cho = jung = jong = '';
    }

    for (const ch of String(text)) {
      // 영문 대문자 중 쌍자음 키가 아니면 소문자로 취급 (예: K → ㅏ)
      let jamo = KEY_TO_JAMO[ch];
      if (!jamo && /[A-Z]/.test(ch)) jamo = KEY_TO_JAMO[ch.toLowerCase()];

      if (!jamo) { flush(); out += ch; continue; }       // 숫자·기호는 그대로

      if (isVowel(jamo)) {
        if (cho && !jung) {                                // 초성 + 모음
          jung = jamo;
        } else if (jung && !jong && VOWEL_COMBO[jung + jamo]) {   // 겹모음 (ㅗ+ㅏ=ㅘ)
          jung = VOWEL_COMBO[jung + jamo];
        } else if (cho && jung && jong) {                  // 받침이 다음 글자 초성으로 이동
          let moving;
          if (SPLIT[jong]) { moving = SPLIT[jong][1]; jong = SPLIT[jong][0]; }   // 닭+ㅏ → 달가
          else { moving = jong; jong = ''; }                                      // 각+ㅏ → 가가
          flush();
          if (CHO.indexOf(moving) !== -1) { cho = moving; jung = jamo; }
          else { out += moving; jung = jamo; }
        } else {                                           // 모음 단독
          flush(); jung = jamo;
        }
      } else if (isConsonant(jamo)) {
        if (cho && jung && !jong && JONG.indexOf(jamo) > 0) {     // 받침 넣기 (ㄸㅃㅉ 는 받침 불가)
          jong = jamo;
        } else if (cho && jung && jong && JONG_COMBO[jong + jamo]) { // 겹받침 (ㄹ+ㄱ=ㄺ)
          jong = JONG_COMBO[jong + jamo];
        } else {                                                  // 새 글자의 초성
          flush(); cho = jamo;
        }
      }
    }
    flush();
    return out;
  }

  /* 문자열이 한글 자모 키(영문자)를 몇 % 포함하는지 — 참고용 */
  function containsHangul(text) { return /[ㄱ-ㆎ가-힣]/.test(text); }

  global.Hangul = { korToEng: korToEng, engToKor: engToKor, containsHangul: containsHangul,
                    KEY_TO_JAMO: KEY_TO_JAMO, CHO: CHO, JUNG: JUNG, JONG: JONG };
})(typeof window !== 'undefined' ? window : globalThis);

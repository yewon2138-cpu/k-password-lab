/* 한영 변환 검증 테스트 (Node.js로 실행: node tests/test_hangul.js)
 * 1) 현대 한글 완성형 음절 11,172자를 모두 영문 자판으로 바꿨다가 다시 한글로 조합 → 원래 글자와 같은지
 * 2) 2음절 조합 무작위 200,000쌍 왕복 검증 (시드 고정 → 누가 실행해도 같은 표본)
 * 3) 초성·중성·종성 분해 개수 검증 (19 × 21 × 28 = 11,172)
 * 4) 대표 사례(겹모음, 겹받침, 쌍자음, 받침 이동) 확인
 */
require('../js/hangul.js');
const H = globalThis.Hangul;

let pass = 0, fail = 0;
const fails = [];
function check(name, cond, detail) {
  if (cond) pass++; else { fail++; if (fails.length < 20) fails.push(name + ' ' + (detail || '')); }
}

// 1) 단일 음절 전수
let single = 0;
for (let c = 0xAC00; c <= 0xD7A3; c++) {
  const s = String.fromCharCode(c);
  const back = H.engToKor(H.korToEng(s));
  check('single ' + s, back === s, '→ ' + back);
  single++;
}
console.log('[1] 단일 음절 전수 검사:', single, '자');

// 2) 2음절 조합 (선형 합동 난수, 시드 20261126)
let seed = 20261126;
function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed; }
const N = 200000;
let pairFail = 0;
for (let i = 0; i < N; i++) {
  const a = String.fromCharCode(0xAC00 + rnd() % 11172);
  const b = String.fromCharCode(0xAC00 + rnd() % 11172);
  const w = a + b;
  const back = H.engToKor(H.korToEng(w));
  if (back !== w) { pairFail++; check('pair ' + w, false, '→ ' + back); } else pass++;
}
console.log('[2] 2음절 무작위 조합:', N, '쌍, 실패', pairFail);

// 3) 구성 개수
check('jamo counts', H.CHO.length === 19 && H.JUNG.length === 21 && H.JONG.length === 28);

// 4) 대표 사례
const cases = [
  ['사랑해', 'tkfkdgo'], ['하루하루', 'gkfngkfn'], ['괜찮아', 'rhoscksgdk'], ['닭갈비', 'ekfrrkfql'],
  ['빨리', 'Qkffl'], ['예쁜', 'dPQms'], ['읽기', 'dlfrrl'], ['값어치', 'rkqtdjcl'], ['의자', 'dmlwk'],
  ['뷁', 'qnpfr'], ['ㅋㅋ', 'zz']
];
cases.forEach(function (c) {
  check('k2e ' + c[0], H.korToEng(c[0]) === c[1], H.korToEng(c[0]));
  check('e2k ' + c[1], H.engToKor(c[1]) === c[0], H.engToKor(c[1]));
});
// 받침 이동, 겹받침 분리
check('각+ㅏ', H.engToKor('rkrk') === '가가');
check('닭+ㅏ', H.engToKor('ekfrk') === '달가');
check('ㄸ은 받침 불가', H.engToKor('rkEk') === '가따');
check('숫자 유지', H.engToKor('tkfkdgo123!') === '사랑해123!');

console.log('\n통과', pass, '/ 실패', fail);
if (fails.length) console.log('실패 예:', fails);
process.exit(fail ? 1 : 0);

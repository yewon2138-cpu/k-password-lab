/* =========================================================
 * build_dictionary.js — 공개 원본 자료 → 앱용 사전 파일 생성 (Node.js)
 * ---------------------------------------------------------
 * 사용법
 *   node tools/build_dictionary.js vocab "원본/한국어 학습용 어휘 목록.txt"
 *   node tools/build_dictionary.js names "원본/이름통계.csv"   (선택: 이름 자료가 있을 때)
 *
 * 앱과 "똑같은" 한영 변환 코드(js/hangul.js)를 불러와 사용하므로
 * 사전을 만들 때의 변환 결과와 앱에서 비교할 때의 변환 결과가 항상 같습니다.
 *
 * 전처리 규칙 (실험 전에 고정, 실험 데이터를 보고 바꾸지 않음)
 *   R1 원본의 모든 행을 읽는다.
 *   R2 동형어 번호 제거: "가다01" → "가다"
 *   R3 형식 필터: 완성형 한글 음절로만 된 항목만 사용
 *      (접사·어미 '-', 띄어쓰기가 있는 구, 기호가 섞인 항목 제외)
 *   R4 같은 단어 중복 제거: 빈도 순위가 가장 높은(숫자가 작은) 것 하나만 남김
 *   R5 두벌식 영문 자판으로 변환 후, 다시 한글로 조합해 원래 단어와 같은지 검증
 *   R6 최소 탐지 길이: 영문 변환 문자열 4자 이상만 사용 (1음절 단어 제외 → 우연 일치 오탐 감소)
 *   R7 zxcvbn은 대소문자를 구분하지 않으므로, 소문자로 같아지는 항목은 빈도 순위가 높은 것만 남김
 *   R8 원본 빈도 순위 오름차순으로 정렬 → zxcvbn user_inputs 의 rank(순서)로 사용
 * ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require(path.join(__dirname, '..', 'js', 'hangul.js'));
require(path.join(__dirname, '..', 'js', 'dict-builder.js'));

async function main() {
  const type = process.argv[2];
  const file = process.argv[3];
  if (!globalThis.DictBuilder.SOURCES[type] || !file) {
    console.log('사용법: node tools/build_dictionary.js <vocab|names> <원본파일>');
    process.exit(1);
  }
  const sha256 = async function (x) { return crypto.createHash('sha256').update(typeof x === 'string' ? Buffer.from(x, 'utf8') : x).digest('hex'); };
  const bytes = new Uint8Array(fs.readFileSync(file));
  const r = await globalThis.DictBuilder.build(type, path.basename(file), bytes, sha256);
  const outFile = path.join(__dirname, '..', 'data', 'dict-' + type + '.js');
  fs.writeFileSync(outFile, r.output, 'utf8');
  console.log('원본 파일 SHA-256 :', r.meta.sourceFileSha256);
  console.log('통계             :', JSON.stringify(r.meta.stats));
  console.log('적용 항목 SHA-256:', r.meta.entriesSha256);
  console.log('저장             :', outFile);
}
main();

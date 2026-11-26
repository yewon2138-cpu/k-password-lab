/* =========================================================
 * dict-builder.js — 사전 전처리 핵심 코드 (Node.js 와 브라우저가 "같은 코드"를 사용)
 *   - tools/build_dictionary.js (명령줄) 와 tools/build.html (브라우저) 가 모두 이 파일을 씁니다.
 *   - 한영 변환은 앱과 같은 js/hangul.js 를 사용합니다.
 * 전처리 규칙 R1~R8 은 아래 preprocess() 에 그대로 구현되어 있습니다.
 * ========================================================= */
(function (global) {
  'use strict';
  const H = global.Hangul;

const MIN_KEY_LENGTH = 4;
const DICT_VERSION = 'v2.0';
const BUILD_DATE = '2026-11-26';

const SOURCES = {
  vocab: {
    id: 'vocab',
    label: '한국어 일반 어휘',
    title: '한국어 학습용 어휘 목록',
    publisher: '국립국어원(발표 당시 국립국어연구원)',
    url: 'https://www.korean.go.kr/front/etcData/etcDataView.do?etc_seq=70',
    baseYear: '2003 (2003.5. 발표, 게시물 최종 수정 2019.5.30.)',
    license: '공공누리 제1유형 (출처표시)',
    selection: '원본 5,965개 항목 전체를 대상으로 R1~R8 규칙만 적용 (사람이 단어를 고르지 않음)',
    rankBasis: '원본 빈도 순위 오름차순, 순위가 비어 있는 항목(고유명사·수사 등)은 그 뒤에 원본 순서(가나다순)대로'
  },
  names: {
    id: 'names',
    label: '한국인 이름',
    title: '(사용자가 제공한 공개 집계 통계)',
    publisher: '',
    url: '',
    baseYear: '',
    license: '',
    selection: '제공 파일의 이름 전체에 R2~R8 적용',
    rankBasis: '건수 내림차순'
  }
};

/* ---------- 파일 읽기 (UTF-8 / UTF-16 / EUC-KR 자동 판별) ---------- */
function decodeBytes(buf) {
  if (buf[0] === 0xFF && buf[1] === 0xFE) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xFE && buf[1] === 0xFF) return new TextDecoder('utf-16be').decode(buf);
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (!utf8.includes('�')) return utf8.replace(/^﻿/, '');
  return new TextDecoder('euc-kr').decode(buf);   // 한국 공공기관 텍스트 파일에 흔한 인코딩
}

/* ---------- 원본 → (단어, 빈도순위, 품사, 등급) 목록 ---------- */
function parseVocab(text) {
  const lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
  const rows = lines.map(function (l) { return l.split('\t').map(function (c) { return c.trim(); }); });
  // 머리글 행 찾기: '단어' 칸이 있는 행
  let hi = rows.findIndex(function (r) { return r.some(function (c) { return c.replace(/\s/g, '') === '단어'; }); });
  if (hi < 0) throw new Error('머리글(단어 열)을 찾지 못했습니다. 원본 형식을 확인하세요.');
  const head = rows[hi].map(function (c) { return c.replace(/\s/g, ''); });
  const col = function (name) { return head.findIndex(function (h) { return h.indexOf(name) !== -1; }); };
  const cRank = col('순위'), cWord = col('단어'), cPos = col('품사'), cGrade = col('등급');
  const out = [];
  rows.slice(hi + 1).forEach(function (r, i) {
    const word = r[cWord];
    if (!word) return;
    const fr = cRank >= 0 ? parseInt(r[cRank], 10) : i + 1;
    out.push({ raw: word, freqRank: Number.isFinite(fr) ? fr : null, srcOrder: i,
               pos: cPos >= 0 ? (r[cPos] || '') : '', grade: cGrade >= 0 ? (r[cGrade] || '') : '' });
  });
  return out;
}

function parseNames(text) {
  // 형식: 이름,건수  (머리글 1줄 허용)
  const out = [];
  text.split(/\r?\n/).forEach(function (l) {
    const p = l.split(/[,\t]/).map(function (c) { return c.trim(); });
    if (!p[0] || isNaN(parseInt((p[1] || '').replace(/,/g, ''), 10))) return;
    out.push({ raw: p[0], count: parseInt(p[1].replace(/,/g, ''), 10), pos: '이름', grade: '' });
  });
  out.sort(function (a, b) { return b.count - a.count; });
  out.forEach(function (o, i) { o.freqRank = i + 1; });
  return out;
}

/* ---------- 순위 비교 ----------
 * 빈도 순위가 있는 항목을 먼저(작은 숫자 우선), 순위가 비어 있는 항목(원본의 고유명사·수사 등)은
 * 그 뒤에 원본 파일 순서대로 둡니다. */
function rankCmp(a, b) {
  const ra = a.freqRank, rb = b.freqRank;
  if (ra !== null && rb !== null && ra !== rb) return ra - rb;
  if (ra === null && rb !== null) return 1;
  if (ra !== null && rb === null) return -1;
  return (a.srcOrder || 0) - (b.srcOrder || 0);
}

/* ---------- 전처리 R2~R8 ---------- */
function preprocess(items) {
  const stats = { raw: items.length, badFormat: 0, duplicate: 0, roundTripFail: 0, tooShort: 0, caseCollision: 0 };
  const excludedExamples = { badFormat: [], tooShort: [], caseCollision: [], roundTripFail: [] };
  const push = function (k, v) { if (excludedExamples[k].length < 15) excludedExamples[k].push(v); };

  // R2, R3
  const byWord = new Map();
  items.forEach(function (it) {
    const w = it.raw.replace(/\d+$/, '').trim();                 // R2
    if (!/^[가-힣]+$/.test(w)) { stats.badFormat++; push('badFormat', it.raw); return; }   // R3
    const prev = byWord.get(w);                                   // R4
    if (prev) {
      stats.duplicate++;
      if (rankCmp(it, prev) < 0) byWord.set(w, Object.assign({}, it, { word: w }));
      return;
    }
    byWord.set(w, Object.assign({}, it, { word: w }));
  });

  // R5, R6, R7
  const list = Array.from(byWord.values()).sort(rankCmp);
  const byLower = new Map();
  const kept = [];
  list.forEach(function (it) {
    const key = H.korToEng(it.word);
    if (H.engToKor(key) !== it.word) { stats.roundTripFail++; push('roundTripFail', it.word); return; }   // R5
    if (key.length < MIN_KEY_LENGTH) { stats.tooShort++; push('tooShort', it.word + '(' + key + ')'); return; } // R6
    const lower = key.toLowerCase();
    if (byLower.has(lower)) { stats.caseCollision++; push('caseCollision', it.word + '→' + byLower.get(lower).word); return; } // R7
    const e = { w: it.word, k: key, f: it.freqRank, p: it.pos, g: it.grade };
    byLower.set(lower, { word: it.word });
    kept.push(e);
  });
  // R8: 이미 빈도 순위 순서
  stats.applied = kept.length;
  stats.appliedWithoutRank = kept.filter(function (e) { return e.f === null; }).length;
  stats.unique = byWord.size;
  return { kept: kept, stats: stats, excludedExamples: excludedExamples };
}


  /** 원본 바이트 → 사전 파일 문자열 (sha256: (Uint8Array|string) => Promise<hex>) */
  async function build(type, fileName, bytes, sha256) {
    const sourceSha = await sha256(bytes);
    const text = decodeBytes(bytes);
    const items = type === 'vocab' ? parseVocab(text) : parseNames(text);
    const r = preprocess(items);
    const entries = r.kept.map(function (e) { return [e.w, e.k, e.f, e.p, e.g]; });
    const entriesSha = await sha256(JSON.stringify(entries));
    const meta = Object.assign({}, SOURCES[type], {
      version: DICT_VERSION, buildDate: BUILD_DATE, sourceFileName: fileName, sourceFileSha256: sourceSha,
      minKeyLength: MIN_KEY_LENGTH,
      rules: ['R1 원본 전체 읽기', 'R2 동형어 번호 제거', 'R3 완성형 한글만', 'R4 중복 제거(빈도 높은 것 유지)',
              'R5 변환·역변환 일치 검증', 'R6 영문 변환 ' + MIN_KEY_LENGTH + '자 이상', 'R7 대소문자 무시 충돌 제거', 'R8 빈도 순위 = rank (순위 없는 항목은 맨 뒤)'],
      stats: r.stats, excludedExamples: r.excludedExamples, entriesSha256: entriesSha,
      columns: ['단어', '영문자판', '원본빈도순위', '품사', '등급']
    });
    const out = '/* 자동 생성 파일 — 직접 수정하지 마세요. tools/build_dictionary.js 또는 tools/build.html 로 다시 만드세요. */\n' +
      'window.KPL_DICTS = window.KPL_DICTS || {};\n' +
      'window.KPL_DICTS.' + type + ' = {\n  "meta": ' + JSON.stringify(meta, null, 2).replace(/\n/g, '\n  ') +
      ',\n  "entries": ' + JSON.stringify(entries) + '\n};\n';
    return { output: out, meta: meta };
  }

  global.DictBuilder = { build: build, SOURCES: SOURCES, MIN_KEY_LENGTH: MIN_KEY_LENGTH };
})(typeof window !== 'undefined' ? window : globalThis);

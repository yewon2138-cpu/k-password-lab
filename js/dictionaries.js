/* =========================================================
 * dictionaries.js — 고정 사전 불러오기 · 합치기 · 무결성(SHA-256) 확인
 * ---------------------------------------------------------
 * data/dict-vocab.js, data/dict-names.js 는 tools/build_dictionary.js 가
 * 공개 원본 자료로부터 자동 생성한 파일입니다. 앱 안에서는 수정할 수 없습니다.
 * ========================================================= */
(function (global) {
  'use strict';

  const ORDER = ['vocab', 'names'];   // 사전 종류 (있는 것만 사용)
  const LABEL = { vocab: '한국어 어휘', names: '한국인 이름' };

  /**
   * 여러 사전을 zxcvbn user_inputs 하나로 합칩니다.
   * zxcvbn은 user_inputs의 "순서"를 rank(빈도 순위)로 쓰므로,
   * 각 사전의 1위, 1위, 2위, 2위 … 처럼 번갈아 넣어 사전끼리 순위 수준을 맞춥니다.
   * (사전이 하나뿐이면 그 사전의 빈도 순서와 완전히 같습니다.)
   */
  function build() {
    const src = global.KPL_DICTS || {};
    const dicts = ORDER.filter(function (id) { return src[id] && src[id].entries && src[id].entries.length; })
      .map(function (id) { return { id: id, label: LABEL[id], meta: src[id].meta, entries: src[id].entries }; });

    const userInputs = [];
    const byKey = {};        // 소문자 영문 키 → [{dict, word, freqRank, rankInInputs}]
    let crossDup = 0;
    const maxLen = Math.max.apply(null, [0].concat(dicts.map(function (d) { return d.entries.length; })));

    for (let i = 0; i < maxLen; i++) {
      dicts.forEach(function (d) {
        const e = d.entries[i];
        if (!e) return;
        const lower = e[1].toLowerCase();
        const info = { dict: d.id, label: d.label, word: e[0], key: e[1], freqRank: e[2] };
        if (byKey[lower]) { byKey[lower].push(info); crossDup++; return; }   // 이미 다른 사전에 같은 키가 있음
        userInputs.push(e[1]);
        info.rank = userInputs.length;      // zxcvbn 이 보게 될 rank
        byKey[lower] = [info];
      });
    }
    const minKey = dicts.length ? Math.min.apply(null, dicts.map(function (d) { return d.meta.minKeyLength; })) : 4;
    return { dicts: dicts, userInputs: userInputs, byKey: byKey, crossDup: crossDup, minKeyLength: minKey };
  }

  async function sha256(text) {
    if (!(global.crypto && global.crypto.subtle)) return null;
    const buf = await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  /** 각 사전의 지문을 브라우저에서 다시 계산해 생성 당시 지문과 비교 + 최종 user_inputs 전체 지문 */
  async function verify(D) {
    const per = [];
    for (const d of D.dicts) {
      const h = await sha256(JSON.stringify(d.entries));
      per.push({ id: d.id, expected: d.meta.entriesSha256, actual: h, ok: h === null ? null : h === d.meta.entriesSha256 });
    }
    const combined = await sha256(JSON.stringify(D.userInputs));
    return { per: per, combined: combined };
  }

  global.Dictionaries = { build: build, verify: verify, LABEL: LABEL };
})(typeof window !== 'undefined' ? window : globalThis);

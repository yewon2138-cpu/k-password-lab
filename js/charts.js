/* =========================================================
 * charts.js — 외부 라이브러리 없이 SVG 로 막대그래프 그리기
 * ========================================================= */
(function (global) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';

  function el(name, attrs, text) {
    const e = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // 위쪽 모서리만 둥근 막대 경로 (아래쪽은 기준선에 딱 붙음)
  function barPath(x, y, w, h) {
    const r = Math.min(4, w / 2, h);
    if (h <= 0) return '';
    return 'M' + x + ',' + (y + h) + ' V' + (y + r) + ' Q' + x + ',' + y + ' ' + (x + r) + ',' + y +
           ' H' + (x + w - r) + ' Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + ' V' + (y + h) + ' Z';
  }

  function showTip(evt, html) {
    const t = document.getElementById('tooltip');
    t.innerHTML = html; t.hidden = false;
    t.style.left = (evt.clientX + 14) + 'px';
    t.style.top = (evt.clientY + 14) + 'px';
  }
  function hideTip() { document.getElementById('tooltip').hidden = true; }

  /**
   * 묶음 막대그래프
   * opts = { categories:[...], series:[{name,color,values:[...]}], yMax, yTicks, format, subLabels }
   */
  function groupedBar(container, opts) {
    const W = 560, H = 300, m = { t: 24, r: 12, b: 64, l: 44 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img' });
    const fmt = opts.format || function (v) { return v.toFixed(2); };
    const y = function (v) { return m.t + ih - (v / opts.yMax) * ih; };

    // 가로 눈금선
    (opts.yTicks || [0, opts.yMax / 2, opts.yMax]).forEach(function (tv) {
      svg.appendChild(el('line', { x1: m.l, x2: W - m.r, y1: y(tv), y2: y(tv), stroke: '#22305a', 'stroke-width': 1 }));
      svg.appendChild(el('text', { x: m.l - 6, y: y(tv) + 4, 'text-anchor': 'end', fill: '#93a2c8', 'font-size': 11 }, String(tv)));
    });

    const nC = opts.categories.length, nS = opts.series.length;
    const groupW = iw / Math.max(nC, 1);
    const barW = Math.min(36, (groupW * 0.7 - (nS - 1) * 2) / nS);
    const totalW = barW * nS + (nS - 1) * 2;

    opts.categories.forEach(function (cat, ci) {
      const gx = m.l + groupW * ci + (groupW - totalW) / 2;
      opts.series.forEach(function (s, si) {
        const v = s.values[ci];
        const x = gx + si * (barW + 2);
        if (v === null || v === undefined || isNaN(v)) {
          svg.appendChild(el('text', { x: x + barW / 2, y: y(0) - 4, 'text-anchor': 'middle', fill: '#6b7aa3', 'font-size': 10 }, '해당없음'));
          return;
        }
        const top = y(Math.max(v, 0));
        const p = el('path', { d: barPath(x, top, barW, y(0) - top), fill: s.color });
        // 마우스를 올리면 정확한 값 표시 (넓은 투명 영역으로 잡기 쉽게)
        const hit = el('rect', { x: x - 1, y: m.t, width: barW + 2, height: ih, fill: 'transparent' });
        const html = '<b>' + cat + '</b><br>' + s.name + ': ' + fmt(v) + (opts.subLabels ? '<br>' + opts.subLabels[ci] : '');
        hit.addEventListener('mousemove', function (e) { showTip(e, html); });
        hit.addEventListener('mouseleave', hideTip);
        svg.appendChild(p);
        // 막대 위 값 라벨 (텍스트 색은 막대 색이 아닌 본문 색)
        svg.appendChild(el('text', { x: x + barW / 2, y: top - 5, 'text-anchor': 'middle', fill: '#e6ecff', 'font-size': 10.5 }, fmt(v)));
        svg.appendChild(hit);
      });
      // x축 라벨 (길면 두 줄)
      const lines = wrap(cat, 9);
      lines.forEach(function (ln, li) {
        svg.appendChild(el('text', { x: m.l + groupW * ci + groupW / 2, y: H - m.b + 18 + li * 14, 'text-anchor': 'middle', fill: '#c8d3ff', 'font-size': 11.5 }, ln));
      });
      if (opts.subLabels) {
        svg.appendChild(el('text', { x: m.l + groupW * ci + groupW / 2, y: H - m.b + 18 + lines.length * 14, 'text-anchor': 'middle', fill: '#93a2c8', 'font-size': 10.5 }, opts.subLabels[ci]));
      }
    });
    svg.appendChild(el('line', { x1: m.l, x2: W - m.r, y1: y(0), y2: y(0), stroke: '#4a5a8a', 'stroke-width': 1 }));

    container.innerHTML = '';
    if (nS > 1) {
      const lg = document.createElement('div'); lg.className = 'legend';
      lg.innerHTML = opts.series.map(function (s) {
        return '<span><i class="swatch" style="background:' + s.color + '"></i>' + s.name + '</span>';
      }).join('');
      container.appendChild(lg);
    }
    container.appendChild(svg);
  }

  function wrap(text, n) {
    if (text.length <= n) return [text];
    const cut = text.indexOf('(') > 0 ? text.indexOf('(') : n;
    return [text.slice(0, cut), text.slice(cut)];
  }

  global.Charts = { groupedBar: groupedBar };
})(window);

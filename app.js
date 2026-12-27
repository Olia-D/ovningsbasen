/* Övningsbasen – static practice app. Content lives in content/*.json; this file is the engine. */
(function () {
  'use strict';

  var KEY = 'ovb-progress-v1';
  var app = document.getElementById('app');
  var rankEl = document.getElementById('rank');
  var manifest = null;
  var SHOW_HANGAR = false; // Hangaren (characters and worlds) is hidden for now: set to true to bring it back

  var cache = {};
  var progress = loadProgress();
  var session = null; // current quiz state

  // ---------- storage (local now; sync adapter can wrap these two functions) ----------
  function loadProgress() {
    try { var p = JSON.parse(localStorage.getItem(KEY)); return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {}; } catch (e) { return {}; }
  }
  function saveProgress() {
    progress.ts = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch (e) { /* private mode: keep in memory */ }
    renderRank();
    if (typeof schedulePush === 'function') schedulePush();
  }
  function rec(id) { progress.items = progress.items || {}; return progress.items[id] = progress.items[id] || {}; }

  // ---------- ranks ----------
  var RANKS = [[0, 'Kadett'], [100, 'Fänrik'], [250, 'Löjtnant'], [500, 'Kapten'], [900, 'Örlogskapten'], [1500, 'Kommendörkapten'], [2500, 'Kommendör'], [4000, 'Amiral']];
  function rankOf(xp) { var r = RANKS[0]; for (var i = 0; i < RANKS.length; i++) if (xp >= RANKS[i][0]) r = RANKS[i]; return r; }
  function nextRank(xp) { for (var i = 0; i < RANKS.length; i++) if (xp < RANKS[i][0]) return RANKS[i]; return null; }
  function renderRank() {
    var xp = progress.xp || 0, r = rankOf(xp), n = nextRank(xp);
    rankEl.innerHTML = '<b>' + r[1] + '</b><br>' + xp + ' m' + (n ? '<span class="tonext">' + (n[0] - xp) + ' m kvar till ' + n[1] + '</span>' : '');
  }

  // ---------- text helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fracHTML(n, d) { return '<span class="frac" aria-label="' + esc(fracWords(n, d)) + '"><span>' + n + '</span><span>' + d + '</span></span>'; }
  // **bold**, fractions like 3/4 rendered stacked, line breaks
  function fmt(s) {
    var h = esc(s);
    h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    h = h.replace(/(^|[^\w*])\*(?=\S)([^*\n]+?)\*(?![\w*])/g, '$1<i>$2</i>');
    h = h.replace(/\[\[~(.+?)~\]\]/g, '<s lang="en">$1</s>');
    h = h.replace(/\[\[(.+?)\]\]/g, '<span lang="en" class="enw">$1</span>');
    h = h.replace(/(^|[^\d\/])(\d{1,2})\/(\d{1,2})(?![\d\/])([?!.,:]?)/g, function (m, pre, n, d, p) { return pre + '<span class="nw">' + fracHTML(n, d) + p + '</span>'; });
    return h.replace(/\n/g, '<br>');
  }
  var NUM = ['noll', 'en', 'två', 'tre', 'fyra', 'fem', 'sex', 'sju', 'åtta', 'nio', 'tio', 'elva', 'tolv'];
  var ORD = { 3: 'tredjedel', 4: 'fjärdedel', 5: 'femtedel', 6: 'sjättedel', 7: 'sjundedel', 8: 'åttondel', 9: 'niondel', 10: 'tiondel', 11: 'elftedel', 12: 'tolftedel', 20: 'tjugondel' };
  function fracWords(n, d) {
    n = +n; d = +d;
    if (d === 1) return (NUM[n] || n) + ' hela';
    if (d === 2) return n === 1 ? 'en halv' : (NUM[n] || n) + ' halvor';
    if (ORD[d] && n <= 12) return (NUM[n] || n) + ' ' + ORD[d] + (n === 1 ? '' : 'ar');
    return n + ' delat med ' + d;
  }
  function speechText(s) {
    return String(s || '').replace(/\*\*/g, '').replace(/−\s?(?=\d)/g, function (m, o, str) { return /\d\s*$/.test(str.slice(0, o)) ? ' minus ' : 'minus '; }).replace(/→/g, ', sedan ').replace(/(\d\s*)=/g, '$1 blir ').replace(/=\s*(?=\d)/g, ' blir ').replace(/=/g, ', ').replace(/_{2,}/g, ', … ,').replace(/(\d{1,2})\/(\d{1,2})/g, function (m, n, d) { return fracWords(n, d); });
  }

  // ---------- read aloud (Swedish) ----------
  var voices = {};
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    var vs = speechSynthesis.getVoices() || [];
    voices.sv = vs.filter(function (v) { return /^sv/i.test(v.lang); })[0] || null;
    voices.en = vs.filter(function (v) { return /^en-GB/i.test(v.lang); })[0] || vs.filter(function (v) { return /^en/i.test(v.lang); })[0] || null;
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function speakBtn(text, lang, label) {
    if (!('speechSynthesis' in window)) return '';
    if (!(lang === 'en' && label)) return ''; // no read-aloud: Lev reads himself; only English word pronunciation stays
    var en = lang === 'en';
    return '<button class="speak' + (label ? ' speak-lbl' : '') + '" type="button" data-say="' + esc(text) + '"' + (en ? ' data-lang="en"' : '') + ' aria-label="' + (en ? 'Lyssna på engelska' : 'Läs upp') + '">🔊' + (label ? ' ' + esc(label) : '') + '</button>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-say]');
    if (!b) return;
    try {
      speechSynthesis.cancel();
      var allEn = b.getAttribute('data-lang') === 'en';
      String(b.getAttribute('data-say')).split(/\[\[|\]\]/).forEach(function (seg, i) {
        var en = allEn || i % 2 === 1;
        seg = en ? seg.replace(/\*\*|~/g, '').replace(/_{2,}/g, ', … ,') : speechText(seg);
        if (!seg.replace(/[\s.,…]/g, '')) return;
        var u = new SpeechSynthesisUtterance(seg);
        u.lang = en ? 'en-GB' : 'sv-SE'; u.rate = en ? 0.85 : 0.92;
        var v = en ? voices.en : voices.sv; if (v) u.voice = v;
        speechSynthesis.speak(u);
      });
    } catch (err) { /* ignore */ }
  });

  // ---------- visuals (SVG generators) ----------
  var C = { fill: '#3fa7d6', fill2: '#ffb703', line: '#1b2333', soft: '#dbe7f3' };
  function bar(o) {
    var w = 300, h = 46, parts = o.parts, fw = w / parts, s = '';
    for (var i = 0; i < parts; i++) s += '<rect x="' + (10 + i * fw) + '" y="8" width="' + fw + '" height="' + h + '" fill="' + (i < o.filled ? (o.color || C.fill) : i < o.filled + (o.filled2 || 0) ? C.fill2 : '#fff') + '" stroke="' + C.line + '" stroke-width="2"/>';
    return '<svg viewBox="0 0 320 62" role="img" aria-label="' + esc(o.label || (o.filled + ' av ' + parts + ' delar färgade')) + '">' + s + '</svg>';
  }
  function compareBars(o) {
    var rows = o.rows, h = rows.length * 62 + 6, s = '';
    rows.forEach(function (r, k) {
      var fw = 240 / r.parts, y = 6 + k * 62;
      for (var i = 0; i < r.parts; i++) s += '<rect x="' + (10 + i * fw) + '" y="' + y + '" width="' + fw + '" height="44" fill="' + (i < r.filled ? (k % 2 ? C.fill2 : C.fill) : '#fff') + '" stroke="' + C.line + '" stroke-width="2"/>';
      s += svgFrac(285, y + 18, r.filled, r.parts, 18);
    });
    return '<svg viewBox="0 0 320 ' + h + '" role="img" aria-label="' + esc(o.label || 'Jämförelse av bråk') + '">' + s + '</svg>';
  }
  function svgFrac(x, y, n, d, size) {
    var f = 'font-family="Lexend,sans-serif" font-weight="700" text-anchor="middle" fill="' + C.line + '" font-size="' + size + '"';
    return '<text x="' + x + '" y="' + y + '" ' + f + '>' + n + '</text>' +
      '<line x1="' + (x - size * 0.45) + '" y1="' + (y + 4) + '" x2="' + (x + size * 0.45) + '" y2="' + (y + 4) + '" stroke="' + C.line + '" stroke-width="2"/>' +
      '<text x="' + x + '" y="' + (y + size + 5) + '" ' + f + '>' + d + '</text>';
  }
  function lineRow(r, y, showLabels) {
    var x0 = 30, x1 = 290, len = x1 - x0, s = '';
    s += '<line x1="' + x0 + '" y1="' + y + '" x2="' + x1 + '" y2="' + y + '" stroke="' + C.line + '" stroke-width="3" stroke-linecap="round"/>';
    if (r.highlight != null) {
      var hx = x0 + len * r.highlight / r.den;
      s += '<line x1="' + x0 + '" y1="' + y + '" x2="' + hx + '" y2="' + y + '" stroke="' + (r.color || C.fill) + '" stroke-width="8" stroke-linecap="round"/>';
    }
    for (var i = 0; i <= r.den; i++) {
      var x = x0 + len * i / r.den, end = (i === 0 || i === r.den);
      s += '<line x1="' + x + '" y1="' + (y - (end ? 12 : 8)) + '" x2="' + x + '" y2="' + (y + (end ? 12 : 8)) + '" stroke="' + C.line + '" stroke-width="' + (end ? 3 : 2) + '"/>';
      if (end) s += '<text x="' + x + '" y="' + (y + 34) + '" font-size="18" text-anchor="middle" font-family="Lexend,sans-serif" font-weight="700" fill="' + C.line + '">' + (i === 0 ? '0' : '1') + '</text>';
      else if (showLabels) s += svgFrac(x, y + 28, i, r.den, 14);
    }
    if (r.highlight != null && r.icon) {
      var ix = x0 + len * r.highlight / r.den;
      s += '<text x="' + ix + '" y="' + (y - 16) + '" font-size="24" text-anchor="middle">' + r.icon + '</text>';
    }
    if (r.arrow != null) {
      var ax = x0 + len * r.arrow / r.den;
      s += '<path d="M' + ax + ' ' + (y - 14) + ' l-9 -16 h18 z" fill="#e85d04"/>';
    }
    return s;
  }
  function numberLine(o) {
    var showLabels = o.labels === 'all';
    var s = lineRow(o, 52, showLabels);
    return '<svg viewBox="0 0 320 ' + (showLabels ? 112 : 96) + '" role="img" aria-label="' + esc(o.label || 'Tallinje från 0 till 1') + '">' + s + '</svg>';
  }
  function compareLines(o) {
    var s = '', gap = 84, top = 44, h = top + gap * (o.rows.length - 1) + 60;
    o.rows.forEach(function (r, k) { s += lineRow(r, top + k * gap, true); });
    if (o.guide != null) {
      var gx = 30 + 260 * o.guide;
      o.rows.forEach(function (r, k) { var y = top + k * gap; s += '<line x1="' + gx + '" y1="' + (y - 22) + '" x2="' + gx + '" y2="' + (y + 10) + '" stroke="#e85d04" stroke-width="2.5" stroke-dasharray="5 4"/>'; });
    }
    return '<svg viewBox="0 0 320 ' + h + '" role="img" aria-label="' + esc(o.label || 'Tallinjer som jämförs') + '">' + s + '</svg>';
  }
  function groups(o) {
    var per = o.total / o.groups, cols = Math.min(per, 6), rows = Math.ceil(per / cols);
    var bw = cols * 30 + 16, bh = rows * 30 + 14, gpr = Math.max(1, Math.min(o.groups, Math.floor(300 / (bw + 8))));
    if (o.groups === 4 && gpr === 3) gpr = 2;
    var grows = Math.ceil(o.groups / gpr), W = gpr * (bw + 8) + 8, H = grows * (bh + 10) + 6, s = '';
    for (var g = 0; g < o.groups; g++) {
      var gx = 8 + (g % gpr) * (bw + 8), gy = 6 + Math.floor(g / gpr) * (bh + 10), on = g < (o.highlight || 0);
      s += '<rect x="' + gx + '" y="' + gy + '" width="' + bw + '" height="' + bh + '" rx="10" fill="' + (on ? '#fff1c7' : '#f3f6fa') + '" stroke="' + (on ? '#e09f00' : '#b8c6d6') + '" stroke-width="' + (on ? 3 : 2) + '"/>';
      for (var i = 0; i < per; i++) {
        var x = gx + 8 + (i % cols) * 30 + 15, y = gy + 8 + Math.floor(i / cols) * 30 + 22;
        s += '<text x="' + x + '" y="' + y + '" font-size="22" text-anchor="middle">' + (o.icon || '⭐') + '</text>';
      }
    }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="max-width:' + Math.max(W, 200) + 'px" role="img" aria-label="' + esc(o.label || (o.total + ' saker i ' + o.groups + ' lika stora grupper')) + '">' + s + '</svg>';
  }
  function pie(o) {
    // o: {parts, filled, filled2?, count?} – one or more round pizzas/cakes cut in equal slices
    var n = o.parts, cnt = o.count || 1, r = 64, s = '', k = 0;
    for (var p = 0; p < cnt; p++) {
      var cx = 76 + p * 156, cy = 76;
      for (var i = 0; i < n; i++, k++) {
        var col = k < o.filled ? C.fill : k < o.filled + (o.filled2 || 0) ? C.fill2 : '#fff';
        if (n === 1) { s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + col + '" stroke="' + C.line + '" stroke-width="2.5"/>'; continue; }
        var a0 = (i / n) * 2 * Math.PI - Math.PI / 2, a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2;
        var x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0), x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
        s += '<path d="M' + cx + ' ' + cy + ' L' + x0.toFixed(2) + ' ' + y0.toFixed(2) + ' A' + r + ' ' + r + ' 0 0 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' Z" fill="' + col + '" stroke="' + C.line + '" stroke-width="2.5" stroke-linejoin="round"/>';
      }
    }
    var W = cnt * 156 - 4;
    return '<svg viewBox="0 0 ' + W + ' 152" style="max-width:' + (cnt === 1 ? 210 : Math.min(W, 380)) + 'px" role="img" aria-label="' + esc(o.label || (cnt > 1 ? cnt + ' cirklar, var och en delad i ' + n + ' lika stora bitar' : 'Cirkel delad i ' + n + ' lika stora bitar, ' + o.filled + ' färgade')) + '">' + s + '</svg>';
  }
  function itemSet(o) {
    // o: {items:[emoji...], gone:[indexes shown as eaten/removed]}
    var gone = o.gone || [];
    return '<div class="set" role="img" aria-label="' + esc(o.label || o.items.length + ' saker') + '">' + o.items.map(function (it, i) {
      return '<span class="' + (gone.indexOf(i) >= 0 ? 'gone' : '') + '" aria-hidden="true">' + esc(it) + '</span>';
    }).join('') + '</div>';
  }
  function word(v) {
    return '<div class="word"><div class="emo" aria-hidden="true">' + esc(v.emoji || '') + '</div><div class="en" lang="en">' + esc(v.en) + '</div><div class="sv">' + esc(v.sv) + '</div>' + speakBtn(v.en, 'en', 'Lyssna') + '</div>';
  }
  function visual(v) {
    if (!v) return '';
    if (v.type === 'word') return '<div class="vis">' + word(v) + '</div>';
    if (v.type === 'intLine' || v.type === 'barModel' || v.type === 'table') {
      var inner = v.type === 'intLine' ? intLineSVG(v) : v.type === 'barModel' ? barStatic(v) : tableHTML(v, v.answer);
      return '<div class="vis">' + inner + (v.caption ? '<div class="note">' + fmt(v.caption) + '</div>' : '') + '</div>';
    }
    var f = { bar: bar, compareBars: compareBars, numberLine: numberLine, compareLines: compareLines, groups: groups, pie: pie, set: itemSet }[v.type];
    var svg = f ? f(v) : (v.type === 'emoji' ? '<div style="font-size:48px">' + esc(v.text) + '</div>' : '');
    return '<div class="vis">' + svg + (v.caption ? '<div class="note">' + fmt(v.caption) + '</div>' : '') + '</div>';
  }

  // ---------- answer checking ----------
  function norm(s) { return String(s || '').replace(/[‐‑‒–—]/g, '-').replace(/[‘’´`]/g, "'").replace(/…/g, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/^["'“”]+|[.!?,;:"'“”]+$/g, '').trim(); }
  function strip(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function lev(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    for (i = 0; i <= m; i++) d[i] = [i];
    for (j = 0; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) for (j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  // returns {status:'ok'|'near'|'no'|'digits', shown, key}
  function parseNumber(raw) {
    var m = String(raw || '').trim().toLowerCase().match(/^(-?\d+)\s*(?:%|[a-zåäö]*)\s*[.!]?$/);
    return m ? m[1] : null;
  }
  function checkText(q, raw) {
    var accepted = q.answer.map(norm), v = norm(raw);
    if (q.input === 'number') {
      if (!/\d/.test(String(raw))) return { status: 'digits' };
      var num = parseNumber(raw);
      if (num == null) return { status: 'no', key: v.replace(/\s/g, '') };
      return { status: accepted.indexOf(num) >= 0 ? 'ok' : 'no', key: num };
    }
    if (q.input === 'fraction') {
      v = v.replace(/\s/g, '');
      return { status: accepted.some(function (a) { return a.replace(/\s/g, '') === v; }) ? 'ok' : 'no', key: v };
    }
    if (accepted.indexOf(v) >= 0) return { status: 'ok' };
    if (q.strict) return { status: 'no', key: v };
    for (var k = 0; k < accepted.length; k++) {
      var a = accepted[k];
      if (strip(a) === strip(v)) return { status: 'near', shown: q.answer[k] };
      var tol = a.length >= 8 ? 2 : (a.length >= 4 ? 1 : 0);
      if (tol && lev(a, v) <= tol) return { status: 'near', shown: q.answer[k] };
    }
    return { status: 'no', key: v };
  }
  function sameSet(a, b) { if (a.length !== b.length) return false; var x = a.slice().sort(), y = b.slice().sort(); return x.every(function (v, i) { return v === y[i]; }); }
  var answerLang = null; // set per assignment ("en" for glosor)
  function answerText(q) {
    if (q.type === 'single') return q.options[q.answer];
    if (q.type === 'multi') return q.answer.map(function (i) { return String(q.options[i]).replace(/\.(\]\])?$/, '$1'); }).join(' och ');
    return answerLang === 'en' ? '[[' + q.answer[0] + ']]' : q.answer[0];
  }

  // ---------- question rendering (shared by learn "try" and tests) ----------
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  // ---------- wrong answers get a nudge – the answer itself is never shown ----------
  function plainTxt(s) { return String(s == null ? '' : s).replace(/\[\[~?|~?\]\]|\*\*/g, '').toLowerCase(); }
  function answersOf(q) { return q.type === 'single' ? [q.options[q.answer]] : q.type === 'multi' ? q.answer.map(function (i) { return q.options[i]; }) : q.answer; }
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  function impliesAnswer(t, a, typed) {
    // "4 + 4 + 4" or "3 gånger 3" that adds up to a number answer; "tre fjärdedelar" or "4 av 6" for a fraction answer
    var num = /^\d+$/.test(a) ? +a : null, fr = a.match(/^(\d+)\/(\d+)$/), hit = false;
    if (num != null) {
      (t.match(/\d+(\s*\+\s*\d+)+/g) || []).forEach(function (m) { if (m.split('+').reduce(function (x, y) { return x + (+y); }, 0) === num) hit = true; });
      (t.match(/\d+\s*(?:gånger|×|\*|x)\s*\d+/g) || []).forEach(function (m) { var p = m.match(/\d+/g); if (p[0] * p[1] === num) hit = true; });
    }
    if (fr) {
      var n = +fr[1], d = +fr[2];
      if (t.indexOf(fracWords(n, d).toLowerCase()) >= 0) hit = true;
      (t.match(/\d+\s+av\s+\d+/g) || []).forEach(function (m) { var p = m.match(/\d+/g), g1 = gcd(+p[0], +p[1]) || 1, g2 = gcd(n, d) || 1; if (+p[1] && p[0] / g1 === n / g2 && p[1] / g1 === d / g2) hit = true; });
    }
    if (fr) (t.match(/\d+\s*\/\s*\d+/g) || []).forEach(function (m) { var p = m.match(/\d+/g), n2 = +p[0], d2 = +p[1]; if (d2 && n2 * +fr[2] === d2 * +fr[1] && m.replace(/\s/g, '') !== typed) hit = true; });
    var pc = a.match(/^(\d+)\s*%$/);
    if (pc && new RegExp('(^|\\D)' + pc[1] + '\\s*%').test(t)) hit = true;
    return hit;
  }
  function hasAnswer(q, txt, typed) {
    if (!txt) return false;
    var t = plainTxt(txt);
    return answersOf(q).some(function (a) {
      if (impliesAnswer(t, plainTxt(a).trim(), typed)) return true;
      a = plainTxt(a).replace(/[.!?]+$/, '').trim(); if (!a) return false;
      if (/^[\d\/ %,]+$/.test(a)) return new RegExp('(^|[^\\d/])' + a.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + '(?![\\d/])').test(t);
      if (t.indexOf(a) >= 0) return true;
      var la = a.replace(/[^\p{L}\d]/gu, ''); // also catch spelled-out answers like s-n-a-c-k
      return la.length >= 3 && t.replace(/[^\p{L}\d]/gu, '').indexOf(la) >= 0;
    });
  }
  function safe(q, t, typed) { return t && !hasAnswer(q, t, typed) ? t : ''; }
  function digitsEx(q) { var ans = String(q.answer[0]).replace(/\D/g, ''); return ['7', '12', '4', '9'].filter(function (x) { return x !== ans; })[0]; }
  function nudgeFor(q, res) {
    var tk = res.key != null ? String(res.key).replace(/\s/g, '') : undefined;
    var wf = safe(q, q.wrongFeedback && res.key != null && q.wrongFeedback[res.key], tk);
    var extra = safe(q, q.nudge, tk) || safe(q, q.hint, tk);
    if (q.type === 'text' && !q.input) {
      var a = String(q.answer[0]), words = a.split(/\s+/).length, letters = a.replace(/[^\p{L}]/gu, '').length;
      if (q.strict && res.key && res.key.length >= 3 && lev(res.key, norm(a)) <= 2) return wf || (answerLang === 'en' ? 'Nästan! Bara lite fel i stavningen. Titta noga på varje bokstav.' : extra || 'Nästan! Titta noga på slutet av ordet.');
      if (q.strict) return wf || extra || 'Tänk på hur ordet låter' + (words > 1 ? ' (det är ' + words + ' ord)' : '') + '. Du kan lyssna på ordet på korten i Lär dig.';
      return wf || extra || 'Läs frågan en gång till och tänk på vad du lärde dig på korten.';
    }
    if (q.input === 'number') return wf || extra || safe(q, /%|procent/i.test(q.q) ? 'Tänk: 50 % är hälften, 25 % är en fjärdedel och 100 % är allt.' : '', tk) || 'Läs frågan en gång till. Rita gärna en bild. Vilket räknesätt behövs?';
    if (q.input === 'fraction') {
      if (wf || extra) return wf || extra;
      if (/störst|minst/i.test(q.q)) return 'Jämför bitarnas storlek, eller jämför med en halv.';
      if (/enklaste form/i.test(q.q) && !/andel|pilen|pizza|kvar/i.test(q.q)) return 'Vilket tal kan både täljaren och nämnaren delas med?';
      return 'Räkna igen: nämnaren är alla delar, täljaren är delarna som frågan gäller.' + (/enklaste form/i.test(q.q) ? ' Glöm inte att förkorta om det går.' : '');
    }
    if (q.type === 'multi') return wf || extra || 'Minst ett av dina val stämmer inte. Läs varje alternativ noga.';
    return wf || extra || 'Titta noga en gång till och välj ett annat svar.';
  }
  function renderQuestion(q, box, onDone, opts) {
    if (q.type === 'mission') return renderMission(q, box, onDone, opts);
    opts = opts || {};
    var order = (q.type === 'single' || q.type === 'multi') ? (q.keepOrder ? q.options.map(function (_, i) { return i; }) : shuffle(q.options.map(function (_, i) { return i; }))) : null;
    var name = 'q' + Math.random().toString(36).slice(2, 8);
    var need = q.type === 'multi' ? q.answer.length : 1;
    var html = '<div class="qrow"><div class="q">' + fmt(q.q) + '</div></div>' + visual(q.visual);
    if (q.type === 'multi') html += '<p class="hint-count" aria-live="polite">Välj ' + need + ' svar.</p>';
    var btnHtml = '<button class="btn check" type="button" disabled>' + (opts.exam ? 'Svara' : 'Kolla') + '</button>';
    if (order) {
      html += '<div class="opts' + (q.layout === 'words' ? ' words' : '') + (q.options.length === 4 && q.options.every(function (o) { return String(o).length < 22; }) ? ' two' : '') + '" role="' + (q.type === 'multi' ? 'group' : 'radiogroup') + '" aria-label="Svarsalternativ">';
      order.forEach(function (oi) {
        html += '<label class="opt" data-i="' + oi + '"><input type="' + (q.type === 'multi' ? 'checkbox' : 'radio') + '" name="' + name + '" value="' + oi + '"><span class="otext">' + fmt(q.options[oi]) + '</span><span class="mark" aria-hidden="true"></span></label>';
      });
      html += '</div><div class="row end">' + btnHtml + '</div>';
    } else if (q.input === 'fraction') {
      html += '<div class="ansrow"><div class="fracin"><input inputmode="numeric" pattern="[0-9]*" aria-label="Täljare" class="fn" autocomplete="off"><div class="bar"></div><input inputmode="numeric" pattern="[0-9]*" aria-label="Nämnare" class="fd" autocomplete="off"></div>' + btnHtml + '</div>';
    } else {
      html += '<div class="ansrow"><input class="txt" ' + (q.input === 'number' ? 'inputmode="numeric"' : 'autocapitalize="off" autocorrect="off" spellcheck="false"') + ' autocomplete="off" aria-label="Skriv ditt svar" placeholder="Skriv ditt svar">' + btnHtml + '</div>';
    }
    if (q.hint) html += '<details class="note hint"><summary>Behöver du en ledtråd?</summary>' + fmt(q.hint) + '</details>';
    html += '<div class="fbwrap" aria-live="polite"></div>';
    box.innerHTML = html;

    // ignore taps for a moment so a double-tap on the previous button can't pick an answer
    box.classList.add('guard');
    setTimeout(function () { box.classList.remove('guard'); }, 450);

    // The answer is never shown. A wrong answer gets a hint and the question stays until it is right;
    // only the first try counts as "rätt".
    var checkBtn = box.querySelector('.check'), fbw = box.querySelector('.fbwrap'), countEl = box.querySelector('.hint-count'), answered = false, miss = 0, lastVal = null, tried = [];
    function markTried(i) { var l = box.querySelector('.opt[data-i="' + i + '"]'); if (!l) return; var x = l.querySelector('input'); x.checked = false; x.disabled = true; l.classList.add('tried'); l.classList.remove('sel'); l.querySelector('.mark').textContent = '✗'; }
    function showMiss(nudge) {
      var link = miss >= 3 && opts.cardLink ? '<p style="margin:8px 0 0"><a class="btn secondary small" href="' + opts.cardLink + '">📘 Titta på kortet igen</a></p>' : '';
      fbw.innerHTML = '<div class="fb again pop"><span class="head">' + (miss === 1 ? 'Inte riktigt – försök igen! 🔍' : 'Inte än – du klarar det! 🔍') + '</span>' + fmt(nudge) + link + '</div>';
    }
    if (opts.resume && opts.resume.miss) {
      miss = opts.resume.miss; lastVal = opts.resume.val; tried = (opts.resume.tried || []).slice();
      tried.forEach(markTried);
      showMiss(nudgeFor(q, { key: null }));
    }
    if (opts.burned) miss = Math.max(miss, 1); // missed before Avbryt: a restart can't turn it into a first-try point
    function current() {
      if (order) return Array.prototype.map.call(box.querySelectorAll('input:checked'), function (i) { return +i.value; });
      if (q.input === 'fraction') { var n = box.querySelector('.fn').value.trim(), d = box.querySelector('.fd').value.trim(); return (n && d) ? n + '/' + d : ''; }
      return box.querySelector('.txt').value;
    }
    function refresh() {
      if (answered) return;
      var c = current();
      if (q.type === 'multi') {
        checkBtn.disabled = c.length !== need;
        Array.prototype.forEach.call(box.querySelectorAll('input'), function (i) { i.disabled = !i.checked && c.length >= need; });
        var left = need - c.length;
        countEl.textContent = left > 0 ? 'Välj ' + left + (c.length ? ' till.' : ' svar.') : 'Klart! Tryck på Kolla.';
      } else checkBtn.disabled = Array.isArray(c) ? c.length === 0 : !String(c).trim();
      if (order) Array.prototype.forEach.call(box.querySelectorAll('.opt'), function (l) { l.classList.toggle('sel', l.querySelector('input').checked); });
    }
    box.addEventListener('input', refresh);
    box.addEventListener('change', function (e) {
      refresh();
      if (order && !checkBtn.disabled) { try { checkBtn.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (err) { } }
    });
    box.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || checkBtn.disabled || answered || e.target.tagName !== 'INPUT') return;
      e.preventDefault(); checkBtn.click();
    });
    checkBtn.addEventListener('click', function () {
      if (answered) return;
      var c = current(), res;
      if (q.type === 'single') res = { status: c[0] === q.answer ? 'ok' : 'no', key: String(c[0]) };
      else if (q.type === 'multi') res = { status: sameSet(c, q.answer) ? 'ok' : 'no', key: c.slice().sort().join(',') };
      else res = checkText(q, c);
      if (res.status === 'digits') { fbw.innerHTML = '<div class="fb near pop"><span class="head">Skriv svaret med siffror</span>Till exempel: ' + digitsEx(q) + '</div>'; return; }
      if (opts.exam) {
        // test mode: one try, nothing tells whether it was right – the result comes at the end
        answered = true; if (countEl) countEl.remove();
        Array.prototype.forEach.call(box.querySelectorAll('input'), function (i) { i.disabled = true; });
        if (order) Array.prototype.forEach.call(box.querySelectorAll('.opt'), function (l) {
          l.classList.remove('sel'); if (l.querySelector('input').checked) { l.classList.add('chosen'); l.querySelector('.mark').textContent = 'Ditt svar'; }
        });
        var hd = box.querySelector('.hint'); if (hd) hd.remove();
        fbw.innerHTML = '<div class="fb saved pop"><span class="head">📝 Svaret är sparat</span>Rätt och fel ser du när testet är klart.</div>';
        checkBtn.remove();
        var given = q.type === 'single' ? q.options[c[0]] : q.type === 'multi' ? c.map(function (i) { return q.options[i]; }).join(' och ') : String(c).trim();
        onDone(res.status === 'ok' || res.status === 'near', fbw, undefined, false, given);
        return;
      }
      var valKey = Array.isArray(c) ? c.slice().sort().join(',') : norm(c);
      if (res.status === 'no' && lastVal != null && valKey === lastVal) {
        if (!fbw.querySelector('.samenote')) fbw.insertAdjacentHTML('beforeend', '<p class="note samenote pop" style="margin:6px 0 0">Ändra ditt svar först 🙂</p>');
        return;
      }
      if (res.status === 'no') {
        miss++; lastVal = valKey;
        if (q.type === 'single') { tried.push(c[0]); markTried(c[0]); }
        else if (q.type === 'multi') Array.prototype.forEach.call(box.querySelectorAll('input'), function (i) { i.checked = false; i.disabled = false; });
        showMiss(nudgeFor(q, miss === 1 ? res : { key: miss === 2 ? res.key : null }));
        if (opts.onMiss) opts.onMiss({ miss: miss, val: valKey, tried: tried.slice() });
        if (!order) { var f = box.querySelector('.txt') || box.querySelector('.fn'); try { f.focus({ preventScroll: true }); f.select(); } catch (e) { } }
        refresh();
        try { fbw.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { }
        return;
      }
      if (countEl) countEl.remove();
      answered = true;
      Array.prototype.forEach.call(box.querySelectorAll('input'), function (i) { i.disabled = true; });
      if (order) Array.prototype.forEach.call(box.querySelectorAll('.opt'), function (l) {
        if (l.querySelector('input').checked) { l.classList.add('right'); l.querySelector('.mark').textContent = '✓ Ditt svar'; }
      });
      var first = miss === 0, msg;
      if (res.status === 'near') msg = '<span class="head">Nästan rätt – räknas som rätt! 👍</span>Det stavas: <b>' + esc(res.shown) + '</b>' + (q.explain ? '<br>' + fmt(q.explain) : '');
      else msg = '<span class="head">' + (first ? pick(['Rätt! 🎉', 'Snyggt! ⭐', 'Precis! 🚀', 'Helt rätt! 💪']) : 'Rätt! Bra kämpat 💪') + '</span>' + (q.explain ? fmt(q.explain) : '');
      fbw.innerHTML = '<div class="fb ok pop">' + msg + '</div>';
      checkBtn.remove();
      onDone(first, fbw, undefined, !first);
    });
    var firstIn = box.querySelector('input'); if (firstIn && q.type === 'text' && opts.autofocus !== false) setTimeout(function () { autoFocus(firstIn, {}); }, 60);
  }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

  // ---------- missions: model first, then maths ----------
  // A mission shows the story (sentences or clue cards) and walks through steps.
  // Each step renderer gets (step, ctx, done) and returns { show: fn } for "Visa mig".
  function normNum(s) { return String(s == null ? '' : s).replace(/[−–—]/g, '-').replace(/\s+/g, '').replace(/^\+/, ''); }
  function intLineSVG(o) {
    // o: {min,max,start,marks:[{at,label}],jumps:[{from,to}], pos, tick, label}
    var x0 = 22, x1 = 298, len = x1 - x0, y = 70, span = o.max - o.min, s = '';
    var X = function (v) { return x0 + len * (v - o.min) / span; };
    var tick = o.tick || (span <= 24 ? 1 : span <= 60 ? 5 : span <= 120 ? 10 : 50);
    var lab = o.labelEvery || (span <= 12 ? 1 : span <= 24 ? 2 : span <= 60 ? 10 : span <= 120 ? 20 : 100);
    s += '<line x1="' + x0 + '" y1="' + y + '" x2="' + x1 + '" y2="' + y + '" stroke="' + C.line + '" stroke-width="3"/>';
    for (var v = Math.ceil(o.min / tick) * tick; v <= o.max; v += tick) {
      var big = v % lab === 0, zero = v === 0;
      s += '<line x1="' + X(v) + '" y1="' + (y - (big ? 9 : 5)) + '" x2="' + X(v) + '" y2="' + (y + (big ? 9 : 5)) + '" stroke="' + (zero ? '#e85d04' : C.line) + '" stroke-width="' + (zero ? 3 : 1.5) + '"/>';
      if (big) s += '<text x="' + X(v) + '" y="' + (y + 28) + '" font-size="13" text-anchor="middle" font-family="Lexend,sans-serif" font-weight="' + (zero && !o.fmt ? 700 : 600) + '" fill="' + (zero && !o.fmt ? '#b54700' : C.line) + '">' + (o.fmt ? o.fmt(v) : (v < 0 ? '−' + (-v) : v)) + '</text>';
    }
    (o.jumps || []).forEach(function (j, i) {
      var a = X(j.from), b = X(j.to), mid = (a + b) / 2, h = 18 + Math.min(26, Math.abs(b - a) / 5), up = j.to > j.from;
      s += '<path d="M' + a + ' ' + (y - 6) + ' Q ' + mid + ' ' + (y - 6 - h * 2) + ' ' + b + ' ' + (y - 6) + '" fill="none" stroke="' + (up ? '#e85d04' : '#1d6fa3') + '" stroke-width="2.5"/>';
      s += '<path d="M' + b + ' ' + (y - 6) + ' l' + (up ? '-7 -6' : '7 -6') + ' m' + (up ? '7 6' : '-7 6') + ' l' + (up ? '-2 -9' : '2 -9') + '" stroke="' + (up ? '#e85d04' : '#1d6fa3') + '" stroke-width="2.5" fill="none"/>';
      var d = j.to - j.from;
      s += '<text x="' + mid + '" y="' + (y - 10 - h) + '" font-size="13" text-anchor="middle" font-family="Lexend,sans-serif" font-weight="700" fill="' + (up ? '#b54700' : '#155a85') + '">' + (d > 0 ? '+' + d : '−' + (-d)) + (o.unit ? ' ' + o.unit : '') + '</text>';
    });
    (o.marks || []).forEach(function (m) {
      s += '<circle cx="' + X(m.at) + '" cy="' + y + '" r="7" fill="' + (m.color || '#1d6fa3') + '" stroke="#fff" stroke-width="2"/>';
      if (m.label) s += '<text x="' + X(m.at) + '" y="' + (y + 46) + '" font-size="12" text-anchor="middle" font-family="Lexend,sans-serif" fill="' + C.line + '">' + esc(m.label) + '</text>';
    });
    return '<svg class="intline" viewBox="0 0 320 ' + (o.marks && o.marks.some(function (m) { return m.label; }) ? 124 : 108) + '" role="img" aria-label="' + esc(o.label || ('Tallinje från ' + o.min + ' till ' + o.max)) + '">' + s + '</svg>';
  }
  function fmtNum(v) { v = +v; return v < 0 ? '−' + (-v) : String(v); }
  function fmtTime(m) { m = +m; var h = Math.floor(m / 60), mm = m - h * 60; return h + '.' + (mm < 10 ? '0' : '') + mm; }

  function barHTML(model, vals, labels, editable) {
    // vals: slot -> display string; editable: wrap slots as buttons
    var partNames = labels.parts && labels.parts.indexOf('|') >= 0 ? labels.parts.split('|').map(function (x) { return x.trim(); }) : null;
    function slot(k, grow, cls, name) {
      var v = vals[k], txt = v == null || v === '' ? '' : (v === '?' ? '?' : v);
      return '<' + (editable ? 'button type="button"' : 'div') + ' class="bm-box ' + (cls || '') + (txt === '?' ? ' q' : '') + (txt === '' ? ' empty' : '') + (name ? ' named' : '') + '" data-slot="' + k + '" style="flex-grow:' + grow + '"><span class="bv">' + (txt === '' ? (editable ? '▢' : '') : esc(txt)) + '</span>' + (name ? '<span class="bn">' + esc(name) + '</span>' : '') + '</' + (editable ? 'button' : 'div') + '>';
    }
    var h = '';
    if (model.type === 'partwhole') {
      h += '<div class="bm-row"><span class="bm-lab">' + esc(labels.whole || 'Helhet') + '</span><div class="bm-bar">' + slot('whole', 1, 'whole') + '</div></div>';
      h += '<div class="bm-row"><span class="bm-lab">' + esc(partNames ? 'Delar' : (labels.parts || 'Delar')) + '</span><div class="bm-bar">' + model.sizes.map(function (sz, i) { return slot('p' + i, sz, 'part p' + (i % 3), partNames && partNames[i]); }).join('') + '</div></div>';
    } else if (model.type === 'compare') {
      var big = model.sizes[0], small = model.sizes[1];
      h += '<div class="bm-row"><span class="bm-lab">' + esc(labels.big || 'Störst') + '</span><div class="bm-bar">' + slot('big', big, 'part p0') + '</div></div>';
      h += '<div class="bm-row"><span class="bm-lab">' + esc(labels.small || 'Minst') + '</span><div class="bm-bar">' + slot('small', small, 'part p1') + slot('diff', big - small, 'diff') + '</div></div>';
      h += '<div class="bm-note">streckad ruta = skillnaden</div>';
    } else if (model.type === 'groups') {
      h += '<div class="bm-row"><span class="bm-lab">' + esc(labels.whole || 'Totalt') + '</span><div class="bm-bar">' + slot('whole', 1, 'whole') + '</div></div>';
      var boxes = '';
      for (var i = 0; i < model.n; i++) boxes += i === 0 ? slot('per', 1, 'part p0') : '<div class="bm-box part p0 mirror" style="flex-grow:1">' + esc(vals.per == null || vals.per === '' ? '' : vals.per) + '</div>';
      h += '<div class="bm-row"><span class="bm-lab">' + esc(labels.parts || (model.n + ' lika delar')) + '</span><div class="bm-bar">' + boxes + '</div></div>';
    }
    return '<div class="barmodel">' + h + '</div>';
  }
  function barStatic(o) { return barHTML({ type: o.model, sizes: o.sizes, n: o.n }, o.values || {}, o.labels || {}, false); }

  function tableHTML(t, answer) {
    var h = '<table class="ptable"><thead><tr><th></th>' + t.cols.map(function (c) { return '<th>' + esc(c.name) + '</th>'; }).join('') + '</tr></thead><tbody>';
    t.rows.forEach(function (r, i) {
      h += '<tr><th>' + esc(r) + '</th>' + t.cols.map(function (c, j) {
        var v = answer && answer[i] ? answer[i][j] : '';
        return '<td>' + esc(v || '') + '</td>';
      }).join('') + '</tr>';
    });
    return h + '</tbody></table>';
  }

  var STEP = {};
  STEP.tap = function (st, ctx, done) {
    var box = ctx.stepBox, sents = ctx.panel.querySelectorAll('.sent');
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || 'Tryck på meningen som är frågan.') + '</p><div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb'), finished = false;
    Array.prototype.forEach.call(sents, function (b) { b.disabled = false; b.classList.add('tappable'); });
    function finish(helped) {
      finished = true;
      Array.prototype.forEach.call(sents, function (b) { b.disabled = true; b.classList.remove('tappable'); });
      st.answer.forEach(function (i) { sents[i].classList.add('isq'); });
      done(helped);
    }
    ctx.onSent = function (i) {
      if (finished) return;
      if (st.answer.indexOf(i) >= 0) { fb.innerHTML = '<div class="fb ok pop"><span class="head">Rätt! ⭐</span>' + fmt(st.why || 'Frågan berättar vad du ska ta reda på.') + '</div>'; finish(false); }
      else fb.innerHTML = '<div class="fb near pop">' + fmt(st.wrong || 'Det där är en ledtråd. Frågan är meningen som frågar något – ofta slutar den med **?**') + '</div>';
    };
    return { show: function () { fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || 'Frågan är den markerade meningen.') + '</div>'; finish(true); } };
  };
  STEP.word = function (st, ctx, done) {
    var box = ctx.stepBox, sent = ctx.sentences[st.sentence];
    var words = sent.split(/(\s+)/);
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || 'Tryck på ordet som visar vad som händer.') + '</p><p class="wordrow">' +
      words.map(function (w, i) { return /\s/.test(w) ? ' ' : '<button type="button" class="wbtn" data-w="' + i + '">' + esc(w) + '</button>'; }).join('') + '</p><div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb'), finished = false;
    var clean = function (w) { return w.toLowerCase().replace(/[.,!?:;]/g, ''); };
    function finish(helped) {
      finished = true;
      Array.prototype.forEach.call(box.querySelectorAll('.wbtn'), function (b) { b.disabled = true; if (st.answer.indexOf(clean(b.textContent)) >= 0) b.classList.add('hit'); });
      done(helped);
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('.wbtn'); if (!b || finished) return;
      if (st.answer.indexOf(clean(b.textContent)) >= 0) { fb.innerHTML = '<div class="fb ok pop"><span class="head">Precis! 🎯</span>' + fmt(st.why || '') + '</div>'; finish(false); }
      else { b.classList.add('miss'); fb.innerHTML = '<div class="fb near pop">' + fmt(st.wrong || 'Inte det ordet. Leta efter ordet som berättar vad som händer eller vad vi jämför.') + '</div>'; }
    });
    return { show: function () { fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || '') + '</div>'; finish(true); } };
  };
  var TOOLS = { numberline: ['📏', 'Tallinje'], table: ['📋', 'Tabell'], bar: ['📊', 'Stapelmodell'] };
  function shuffleKeys(k, mix) { return mix ? shuffle(k) : k; }
  STEP.tool = function (st, ctx, done) {
    var box = ctx.stepBox, opts = st.options || TOOLS;
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || 'Vilket verktyg passar för den här uppgiften?') + '</p><div class="tools' + (st.options ? ' alt' : '') + '">' +
      shuffleKeys(Object.keys(opts), !!st.options).map(function (k) { return '<button type="button" class="toolbtn" data-t="' + esc(k) + '">' + (opts[k][0] ? '<span class="ti">' + opts[k][0] + '</span>' : '') + esc(opts[k][1]) + '</button>'; }).join('') + '</div><div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb'), finished = false;
    function finish(helped) {
      finished = true; Array.prototype.forEach.call(box.querySelectorAll('.toolbtn'), function (b) { b.disabled = true; if (b.getAttribute('data-t') === st.answer) b.classList.add('hit'); });
      if (st.options && st.options[st.answer]) box.insertAdjacentHTML('beforeend', '<p class="chosen">→ ' + fmt(st.options[st.answer][1]) + '</p>');
      done(helped);
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('.toolbtn'); if (!b || finished) return;
      if (b.getAttribute('data-t') === st.answer) { fb.innerHTML = '<div class="fb ok pop"><span class="head">Bra val! 🧰</span>' + fmt(st.why || '') + '</div>'; finish(false); }
      else if (st.label === 'Rimligt?' && st.options && (function () { var w = function (k) { return String(st.options[k][1]).split(/[\s–]/)[0]; }; return w(b.getAttribute('data-t')) === w(st.answer); })()) {
        b.classList.add('miss'); fb.innerHTML = '<div class="fb near pop">Rätt att ' + (/^Ja/.test(st.options[st.answer][1]) ? 'det stämmer' : 'det inte stämmer') + ' – men skälet håller inte. Vilket skäl visar det?</div>';
      }
      else { b.classList.add('miss'); fb.innerHTML = '<div class="fb near pop">' + fmt((st.wrong && st.wrong[b.getAttribute('data-t')]) || (st.options ? ({ 'Välj uträkning': 'Hmm, prova en annan uträkning. ', 'Rimligt?': 'Tänk igen: kan det svaret stämma? ', 'Kolla': 'Räkna efter en gång till. ', 'Vad söker jag?': 'Läs frågan igen – noga. Vad ska du ta reda på? ', 'Räkna': 'Inte riktigt. ' }[st.label] || 'Hmm, prova en annan modell. ') : 'Hmm, prova ett annat verktyg. ') + (st.hint || '')) + '</div>'; }
    });
    return { show: function () { fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || '') + '</div>'; finish(true); } };
  };
  STEP.numberline = function (st, ctx, done) {
    var box = ctx.stepBox, pos = null, jumps = [], finished = false, dir = st.firstDir || null;
    var up = (st.labels && st.labels.up) || 'Uppåt (+)', down = (st.labels && st.labels.down) || 'Nedåt (−)';
    var mode = st.target != null ? 'target' : 'jumps', F = st.time ? fmtTime : fmtNum;
    var end = mode === 'target' ? st.target : st.start + (st.jumps || []).reduce(function (a, b) { return a + b; }, 0);
    function draw() {
      var marks = [];
      if (pos != null) {
        if (mode === 'target') marks.push({ at: st.target, color: '#2a9d8f', label: st.targetLabel || 'mål' });
        marks.push({ at: jumps.length ? jumps[0].from : pos, color: '#1d6fa3', label: jumps.length ? '' : 'start' });
        if (jumps.length) marks.push({ at: pos, color: '#e85d04', label: (mode === 'target' && pos === st.target) ? '' : 'nu: ' + F(pos) });
      }
      box.querySelector('.nlwrap').innerHTML = intLineSVG({ min: st.min, max: st.max, tick: st.tick, labelEvery: st.labelEvery, marks: marks, jumps: jumps, fmt: st.time ? fmtTime : null, unit: st.time ? 'min' : st.unit });
      box.querySelector('.undo').disabled = finished || !jumps.length;
      box.querySelector('.jlog').textContent = jumps.length ? 'Dina hopp: ' + jumps.map(function (j) { var d = j.to - j.from; return d > 0 ? '+' + d : '−' + (-d); }).join('  ') : '';
    }
    var startHtml = st.askStart ? '<div class="nl-start"><label>Var börjar du på tallinjen? ' + numInput('nls') + '</label> <button type="button" class="btn small setstart">Sätt start</button></div>' : '';
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || 'Gör hoppet på tallinjen.') + '</p>' + startHtml +
      '<div class="nlwrap"></div><p class="note jlog" aria-live="polite"></p>' +
      '<div class="nl-ctrl"' + (st.askStart ? ' hidden' : '') + '><div class="dirs"><button type="button" class="dirbtn" data-d="-1">⬅ ' + esc(down) + '</button><button type="button" class="dirbtn" data-d="1">' + esc(up) + ' ➡</button></div>' +
      '<p class="jsize">Hur många steg?</p><div class="ansrow jrow"><input class="txt small jn" inputmode="numeric" pattern="[0-9]*" autocomplete="off" aria-label="Hur många steg?"><button type="button" class="btn small jump">Hoppa</button></div>' +
      '<div class="row"><button type="button" class="btn ghost undo">↶ Ångra</button></div></div>' +
      '<div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb');
    if (!st.askStart) pos = st.start;
    function setDir(d) { dir = d; Array.prototype.forEach.call(box.querySelectorAll('.dirbtn'), function (b) { b.classList.toggle('sel', +b.getAttribute('data-d') === d); }); }
    box.addEventListener('click', function (e) {
      if (finished) return;
      var t = e.target.closest('button'); if (!t) return;
      if (t.classList.contains('setstart')) {
        var v = normNum(box.querySelector('.nls').value);
        if (v === '' || isNaN(+v)) { fb.innerHTML = '<div class="fb near pop">Skriv ett tal, till exempel 3 eller −4. Tryck ± för minus.</div>'; return; }
        if (+v !== st.start && st.start < 0 && +v === -st.start) { fb.innerHTML = '<div class="fb near pop">Rätt tal – men är det plus eller minus? Tryck ± för minus.</div>'; return; }
        if (+v !== st.start) { fb.innerHTML = '<div class="fb near pop">' + fmt(st.startWrong || 'Läs första meningen igen – där står var du börjar.') + '</div>'; return; }
        pos = st.start; fb.innerHTML = '<div class="fb ok pop"><span class="head">Bra start!</span>Nu gör du hoppet.</div>';
        box.querySelector('.nl-start').hidden = true; box.querySelector('.nl-ctrl').hidden = false; draw(); return;
      }
      if (t.classList.contains('dirbtn')) { setDir(+t.getAttribute('data-d')); return; }
      if (t.classList.contains('jump')) {
        var n = parseInt(box.querySelector('.jn').value, 10);
        if (!dir) { fb.innerHTML = '<div class="fb near pop">Välj först: ' + esc(up) + ' eller ' + esc(down) + '?</div>'; return; }
        if (!(n > 0)) { fb.innerHTML = '<div class="fb near pop">Skriv hur många steg du ska hoppa.</div>'; return; }
        var to = pos + dir * n;
        if (to < st.min || to > st.max) { fb.innerHTML = '<div class="fb near pop">Det hoppet går utanför tallinjen. Kolla talet en gång till.</div>'; return; }
        jumps.push({ from: pos, to: to }); pos = to; fb.innerHTML = ''; box.querySelector('.jn').value = ''; draw();
        if (pos === end && st.free && st.jumps && jumps.length < st.jumps.length) { fb.innerHTML = '<div class="fb near pop">Du landade rätt – men gör <b>ett hopp för varje ledtråd</b>, så att du ser hela kedjan. Tryck ↶ Ångra och hoppa steg för steg.</div>'; return; }
        if (pos === end) { fb.innerHTML = '<div class="fb ok pop"><span class="head">Snyggt hoppat! 🚀</span>' + fmt(st.why || '') + '</div>'; finish(false); return; }
        if (st.free) { fb.innerHTML = '<div class="fb again pop">Du står på ' + F(pos) + '. ' + esc(st.nextMsg || 'Nästa hopp!') + '</div>'; return; }
        var sg = end > st.start ? 1 : -1;
        if ((pos - end) * sg > 0) fb.innerHTML = '<div class="fb near pop">Du hoppade för långt – förbi rätt ställe. Tryck ↶ Ångra och prova igen.</div>';
        else if ((pos - st.start) * sg < 0) fb.innerHTML = '<div class="fb near pop">Åt vilket håll? Läs berättelsen igen. Tryck ↶ Ångra och prova igen.</div>';
        else fb.innerHTML = '<div class="fb again pop">Du står på ' + F(pos) + '. Hoppa vidare!</div>';
        return;
      }
      if (t.classList.contains('undo')) { var j = jumps.pop(); if (j) pos = j.from; fb.innerHTML = ''; draw(); return; }
    });
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.classList.contains('jn')) { e.preventDefault(); box.querySelector('.jump').click(); } });
    function finish(helped) {
      finished = true;
      Array.prototype.forEach.call(box.querySelectorAll('button,input'), function (b) { b.disabled = true; });
      ctx.result.nl = { start: st.start, end: pos, total: pos - st.start };
      done(helped);
    }
    draw();
    return {
      show: function () {
        pos = st.start; jumps = [];
        var steps = mode === 'target' ? (st.showJumps || [st.target - st.start]) : st.jumps;
        steps.forEach(function (d) { jumps.push({ from: pos, to: pos + d }); pos += d; });
        if (st.askStart) { box.querySelector('.nl-start').hidden = true; box.querySelector('.nl-ctrl').hidden = false; }
        draw(); fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || '') + '</div>'; finish(true);
      }
    };
  };
  // iPhone/iPad: an input focused by script (not by a finger) gets the caret but no keyboard, and a later tap on it
  // may not open the keyboard either. So: never focus inputs by script on touch screens, and if a tapped input
  // already has focus, release it first so the tap itself focuses it and the keyboard comes up.
  var TOUCH = (function () { try { return window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window; } catch (e) { return false; } })();
  function autoFocus(el, opt) { if (!el || TOUCH) return; try { el.focus(opt || { preventScroll: true }); } catch (e) { } }
  // Home-screen apps (and Safari tabs) can keep running an old copy for days. Compare the version in index.html on the server with the one
  // this page loaded; if they differ, reload (never in the middle of a quiz or mission).
  var BUILD = (function () { try { var m = /app\.js\?v=([^"&]+)/.exec(Array.prototype.map.call(document.scripts, function (x) { return x.src; }).join(' ')); return m ? m[1] : ''; } catch (e) { return ''; } })();
  function checkUpdate() {
    if (!BUILD || !window.fetch) return;
    fetch('index.html?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (t) {
      var m = /app\.js\?v=([^"&]+)/.exec(t);
      if (m && m[1] !== BUILD && !/\/(learn|test|retry|mixed)/.test(location.hash)) location.reload();
    }).catch(function () { });
  }
  setTimeout(checkUpdate, 1500);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkUpdate(); });

  function numInput(cls) {
    return '<span class="numwrap"><button type="button" class="pm" data-for="' + cls + '" aria-label="Byt plus eller minus">±</button><input class="txt small ' + cls + '" inputmode="numeric" pattern="[0-9]*" autocomplete="off"></span>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.pm'); if (!b || b.disabled) return;
    var inp = b.parentNode.querySelector('input'); var v = inp.value.trim();
    inp.value = /^[-−]/.test(v) ? v.replace(/^[-−]/, '') : '−' + v; inp.focus();
  });
  STEP.bar = function (st, ctx, done) {
    var box = ctx.stepBox, vals = {}, sel = null, finished = false, slots = Object.keys(st.slots);
    var chips = st.chips || (function () {
      var c = []; slots.forEach(function (k) { if (c.indexOf(st.slots[k]) < 0) c.push(st.slots[k]); });
      (st.extra || []).forEach(function (x) { if (c.indexOf(String(x)) < 0) c.push(String(x)); });
      if (c.indexOf('?') < 0) c.push('?');
      var num = function (x) { var v = +String(x).replace(',', '.'); return isNaN(v) ? null : v; };
      return c.sort(function (a, b) { if (a === '?') return 1; if (b === '?') return -1; var x = num(a), y = num(b); if (x != null && y != null) return x - y; if (x != null) return -1; if (y != null) return 1; return a < b ? -1 : a > b ? 1 : 0; });
    })();
    function render() {
      box.querySelector('.bmwrap').innerHTML = barHTML(st.model, vals, st.labels || {}, !finished);
    }
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || 'Bygg modellen: tryck på ett tal, sedan på rätt ruta. Det du inte vet än blir **?**') + '</p>' +
      '<div class="chips">' + chips.map(function (c) { return '<button type="button" class="chip" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div>' +
      '<div class="bmwrap"></div><div class="row end"><button type="button" class="btn small bmdone">Kolla modellen</button></div><div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb');
    box.addEventListener('click', function (e) {
      if (finished) return;
      var c = e.target.closest('.chip'), s = e.target.closest('[data-slot]'), d = e.target.closest('.bmdone');
      if (c) { sel = c.getAttribute('data-c'); Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (x) { x.classList.toggle('sel', x === c); }); return; }
      if (s) {
        var k = s.getAttribute('data-slot');
        if (sel == null) { delete vals[k]; } else { vals[k] = sel; sel = null; Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (x) { x.classList.remove('sel'); }); }
        render(); return;
      }
      if (d) {
        var missing = slots.filter(function (k) { return vals[k] == null; });
        if (missing.length) { fb.innerHTML = '<div class="fb near pop">' + fmt('Fyll alla rutor först. Tips: det du inte vet blir **?**') + '</div>'; return; }
        var wrong = slots.filter(function (k) { return String(vals[k]) !== String(st.slots[k]); });
        if (!wrong.length) { fb.innerHTML = '<div class="fb ok pop"><span class="head">Modellen stämmer! 📊</span>' + fmt(st.why || '') + '</div>'; finish(false); }
        else {
          Array.prototype.forEach.call(box.querySelectorAll('[data-slot]'), function (x) { x.classList.toggle('bad', wrong.indexOf(x.getAttribute('data-slot')) >= 0); });
          fb.innerHTML = '<div class="fb near pop">' + (wrong.length === 1 ? 'En ruta' : wrong.length + ' rutor') + ' stämmer inte än (markerade). ' + fmt(st.wrong || 'Läs berättelsen igen: vad är helheten, och vad är delarna?') + '</div>';
        }
      }
    });
    function finish(helped) { finished = true; render(); Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) { b.disabled = true; }); done(helped); }
    render();
    return { show: function () { slots.forEach(function (k) { vals[k] = st.slots[k]; }); fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || '') + '</div>'; finish(true); } };
  };
  // Big tap buttons instead of the browser's own dropdown (iPad's native picker has been unreliable for Lev). The real <select> stays in the DOM, hidden, as the source of truth.
  function pickerize(sel) {
    sel.classList.add('nsel'); sel.setAttribute('tabindex', '-1'); sel.setAttribute('aria-hidden', 'true');
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'kpick'; btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', sel.getAttribute('aria-label') || 'Välj');
    var list = document.createElement('div'); list.className = 'kopts'; list.hidden = true;
    function label() { btn.textContent = sel.value || (sel.options[0] ? sel.options[0].text : 'välj …'); btn.classList.toggle('has', !!sel.value); }
    Array.prototype.forEach.call(sel.options, function (o) {
      if (!o.value) return;
      var c = document.createElement('button'); c.type = 'button'; c.className = 'kopt'; c.textContent = o.value;
      c.addEventListener('click', function () { sel.value = o.value; sel.classList.remove('bad'); sel.dispatchEvent(new Event('change', { bubbles: true })); list.hidden = true; btn.setAttribute('aria-expanded', 'false'); });
      list.appendChild(c);
    });
    btn.addEventListener('click', function () {
      var open = list.hidden, root = sel.closest('.knowlist, .ptable') || document;
      Array.prototype.forEach.call(root.querySelectorAll('.kopts'), function (l) { l.hidden = true; });
      Array.prototype.forEach.call(root.querySelectorAll('.kpick'), function (b) { b.setAttribute('aria-expanded', 'false'); });
      list.hidden = !open; btn.setAttribute('aria-expanded', String(open));
    });
    sel.addEventListener('change', label);
    sel.parentNode.insertBefore(btn, sel.nextSibling); btn.parentNode.insertBefore(list, btn.nextSibling); label();
  }
  STEP.table = function (st, ctx, done) {
    var box = ctx.stepBox, finished = false;
    var h = '<p class="sprompt">' + fmt(st.prompt || 'Fyll i tabellen med hjälp av ledtrådarna. Bocka av ledtrådarna du har använt.') + '</p><div class="tscroll"><table class="ptable edit"><thead><tr><th></th>' +
      st.cols.map(function (c) { return '<th>' + esc(c.name) + '</th>'; }).join('') + '</tr></thead><tbody>';
    st.rows.forEach(function (r, i) {
      h += '<tr><th>' + esc(r) + '</th>' + st.cols.map(function (c, j) {
        return '<td><select data-r="' + i + '" data-c="' + j + '" aria-label="' + esc(r + ' ' + c.name) + '"><option value="">–</option>' + c.options.map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select></td>';
      }).join('') + '</tr>';
    });
    h += '</tbody></table></div><div class="row end"><button type="button" class="btn small tdone">Kolla tabellen</button></div><div class="sfb" aria-live="polite"></div>';
    box.innerHTML = h;
    Array.prototype.forEach.call(box.querySelectorAll('select'), pickerize);
    var fb = box.querySelector('.sfb');
    box.querySelector('.tdone').addEventListener('click', function () {
      if (finished) return;
      var sels = box.querySelectorAll('select'), empty = 0, wrong = 0;
      Array.prototype.forEach.call(sels, function (s) {
        var want = st.answer[+s.getAttribute('data-r')][+s.getAttribute('data-c')];
        s.classList.remove('bad');
        if (!s.value) empty++; else if (s.value !== want) { wrong++; s.classList.add('bad'); }
      });
      if (empty) { fb.innerHTML = '<div class="fb near pop">Fyll i alla rutor först (' + empty + ' kvar). Börja med ledtråden som säger något säkert.</div>'; return; }
      if (wrong) { fb.innerHTML = '<div class="fb near pop">' + (wrong === 1 ? 'En ruta' : wrong + ' rutor') + ' stämmer inte än (markerade). Läs ledtrådarna igen, en i taget.</div>'; return; }
      fb.innerHTML = '<div class="fb ok pop"><span class="head">Pusslet är löst! 🧩</span>' + fmt(st.why || '') + '</div>'; finish(false);
    });
    function finish(helped) { finished = true; Array.prototype.forEach.call(box.querySelectorAll('select,button'), function (b) { b.disabled = true; }); done(helped); }
    return { show: function () {
      Array.prototype.forEach.call(box.querySelectorAll('select'), function (s) { s.value = st.answer[+s.getAttribute('data-r')][+s.getAttribute('data-c')]; s.classList.remove('bad'); s.dispatchEvent(new Event('change')); });
      fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || '') + '</div>'; finish(true);
    } };
  };
  STEP.calc = function (st, ctx, done) {
    var box = ctx.stepBox, finished = false, tries = 0;
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || 'Nu räknar du. Titta på din modell.') + '</p>' +
      (st.expr ? '<p class="expr">' + fmt(st.expr) + '</p>' : '') +
      '<div class="calcrow"><label>Svar: ' + (st.allowNeg ? numInput('cn') : st.time ? '<input class="txt small cn" inputmode="decimal" autocomplete="off" placeholder="t.ex. 9.05">' : '<input class="txt small cn" inputmode="numeric" pattern="[0-9]*" autocomplete="off">') + (st.unit ? ' <span class="unit">' + esc(st.unit) + '</span>' : '') + '</label><button type="button" class="btn small ccheck">Kolla</button></div>' +
      '<div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb'), inp = box.querySelector('.cn');
    function check() {
      if (finished) return;
      var v = normNum(inp.value).replace(/[a-zåäö°]+$/i, '');
      if (st.time) {
        v = v.replace(/^kl(ockan)?\.?/i, '').replace(/[:,]/, '.');
        if (!/^\d{1,2}\.\d{2}$/.test(v)) { fb.innerHTML = '<div class="fb near pop">Skriv klockslaget med timmar, punkt och två siffror för minuterna – till exempel 9.05.</div>'; return; }
        if (st.answer.indexOf(v) >= 0) { fb.innerHTML = '<div class="fb ok pop"><span class="head">' + pick(['Rätt! 🎉', 'Snyggt! ⭐', 'Precis! 🚀']) + '</span>' + fmt(st.why || '') + '</div>'; finish(false); }
        else { tries++; fb.innerHTML = '<div class="fb near pop">' + fmt((st.wrongFeedback && st.wrongFeedback[v]) || (tries === 1 ? 'Inte riktigt. Titta på tidslinjen igen.' : 'Fortfarande inte. Tryck på **💡 Ledtråd** om du vill ha ett tips.')) + '</div>'; }
        return;
      }
      if (v === '' || isNaN(+v)) { fb.innerHTML = '<div class="fb near pop">Skriv svaret med siffror' + (st.allowNeg ? ' (tryck ± för minus)' : '') + '.</div>'; return; }
      if (st.answer.map(normNum).indexOf(String(+v)) >= 0) { fb.innerHTML = '<div class="fb ok pop"><span class="head">' + pick(['Rätt! 🎉', 'Snyggt! ⭐', 'Precis! 🚀']) + '</span>' + fmt(st.why || '') + '</div>'; finish(false); }
      else {
        tries++;
        var custom = st.wrongFeedback && st.wrongFeedback[String(+v)];
        fb.innerHTML = '<div class="fb near pop">' + fmt(custom || (tries === 1 ? 'Inte riktigt. Titta på modellen igen – vad visar den?' : 'Fortfarande inte. Tryck på **💡 Ledtråd** om du vill ha ett tips.')) + '</div>';
      }
    }
    box.querySelector('.ccheck').addEventListener('click', check);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); check(); } });
    function finish(helped) { finished = true; Array.prototype.forEach.call(box.querySelectorAll('button,input'), function (b) { b.disabled = true; }); done(helped); }
    return { show: function () { inp.value = st.time ? st.answer[0] : fmtNum(st.answer[0]); fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || '') + '</div>'; finish(true); } };
  };

  STEP.know = function (st, ctx, done) {
    // st.rows: [{fact, options, answer, why?}] – each fact from the story gets its meaning; distractors get "behövs inte"
    var box = ctx.stepBox, finished = false;
    var h = '<p class="sprompt">' + fmt(st.prompt || 'Vad betyder varje uppgift? Välj för varje rad. Behövs den inte för frågan väljer du **behövs inte**.') + '</p><div class="knowlist">';
    st.rows.forEach(function (r, i) {
      h += '<div class="krow"><span class="kfact">' + fmt(r.fact) + '</span><select data-k="' + i + '" aria-label="' + esc(String(r.fact).replace(/\*\*/g, '')) + '"><option value="">välj …</option>' + shuffle(r.options).map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select></div>';
    });
    h += '</div><div class="row end"><button type="button" class="btn small kdone">Kolla</button></div><div class="sfb" aria-live="polite"></div>';
    box.innerHTML = h;
    Array.prototype.forEach.call(box.querySelectorAll('select'), pickerize);
    var fb = box.querySelector('.sfb');
    box.querySelector('.kdone').addEventListener('click', function () {
      if (finished) return;
      var sels = box.querySelectorAll('select'), empty = 0, wrong = [];
      Array.prototype.forEach.call(sels, function (s) {
        var r = st.rows[+s.getAttribute('data-k')]; s.classList.remove('bad');
        if (!s.value) empty++; else if (s.value !== r.answer) { wrong.push(r); s.classList.add('bad'); }
      });
      if (empty) { fb.innerHTML = '<div class="fb near pop">Välj för alla rader först (' + empty + ' kvar).</div>'; return; }
      if (wrong.length) { fb.innerHTML = '<div class="fb near pop">' + (wrong.length === 1 ? 'En rad' : wrong.length + ' rader') + ' stämmer inte än (markerade). ' + fmt(wrong[0].hint || 'Läs meningen där talet står en gång till.') + '</div>'; return; }
      fb.innerHTML = '<div class="fb ok pop"><span class="head">Nu vet du vad talen betyder! 🗂️</span>' + fmt(st.why || '') + '</div>'; finish(false);
    });
    function finish(helped) { finished = true; Array.prototype.forEach.call(box.querySelectorAll('select,button'), function (b) { b.disabled = true; }); done(helped); }
    return { show: function () {
      Array.prototype.forEach.call(box.querySelectorAll('select'), function (s) { s.value = st.rows[+s.getAttribute('data-k')].answer; s.classList.remove('bad'); s.dispatchEvent(new Event('change')); });
      fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || '') + '</div>'; finish(true);
    } };
  };
  STEP.mark = function (st, ctx, done) {
    // st.find: [{p: phrase, why?}] – every phrase must be found; other numbers in the text are not needed
    var box = ctx.stepBox, finished = false, found = 0;
    var clean = function (w) { return w.toLowerCase().replace(/^[("'“]+|[.,!?:;)"'”]+$/g, ''); };
    var toks = ctx.sentences.map(function (s) { return s.split(/\s+/).filter(Boolean); });
    var owner = {};
    st.find.forEach(function (f, k) {
      var pt = f.p.split(/\s+/).map(clean), hit = false;
      toks.forEach(function (ws, si) {
        if (hit) return;
        for (var w = 0; w + pt.length <= ws.length; w++) {
          var ok = true; for (var j = 0; j < pt.length; j++) if (clean(ws[w + j]) !== pt[j]) { ok = false; break; }
          if (ok) { for (var j2 = 0; j2 < pt.length; j2++) owner[si + ':' + (w + j2)] = k; hit = true; break; }
        }
      });
      if (!hit && window.console) console.warn('mark: phrase not found: ' + f.p);
    });
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || 'Tryck på allt du **behöver** för att svara: talen – och ord som gömmer ett tal. Hoppa över det som inte behövs.') + '</p>' +
      toks.map(function (ws, si) { return '<p class="wordrow">' + ws.map(function (w, wi) { return '<button type="button" class="wbtn" data-k="' + si + ':' + wi + '">' + fmt(w) + '</button>'; }).join(' ') + '</p>'; }).join('') +
      '<p class="note mcount"></p><div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb'), done_ = {};
    function count() { box.querySelector('.mcount').textContent = 'Hittat: ' + found + ((ctx.ck || 0) >= 3 ? '' : ' av ' + st.find.length); }
    function mark(k) {
      done_[k] = true; found++;
      Object.keys(owner).forEach(function (key) { if (owner[key] === k) { var b = box.querySelector('.wbtn[data-k="' + key + '"]'); if (b) b.classList.add('hit'); } });
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('.wbtn'); if (!b || finished) return;
      var key = b.getAttribute('data-k'), k = owner[key];
      if (k != null) {
        if (done_[k]) return;
        mark(k); count();
        var f = st.find[k];
        if (found === st.find.length) { fb.innerHTML = '<div class="fb ok pop"><span class="head">Allt hittat! 🔎</span>' + fmt(st.why || '') + '</div>'; finish(false); }
        else fb.innerHTML = '<div class="fb again pop">✓ ' + fmt(f.why || f.p) + '</div>';
      } else {
        b.classList.add('miss'); setTimeout(function () { b.classList.remove('miss'); }, 900);
        ctx.markWrong = (ctx.markWrong || 0) + 1;
        fb.innerHTML = '<div class="fb near pop">' + (/\d/.test(b.textContent) ? 'Det talet behövs inte för att svara på frågan. Hoppa över det!' : 'Det ordet behöver du inte. Leta efter tal – och ord som gömmer ett tal.') + '</div>';
      }
    });
    function finish(helped) {
      finished = true; Array.prototype.forEach.call(box.querySelectorAll('.wbtn'), function (x) { x.disabled = true; });
      box.insertAdjacentHTML('beforeend', '<p class="chosen">' + st.find.map(function (f) { return fmt(f.why || f.p); }).join(' · ') + '</p>');
      done(helped);
    }
    count();
    return { show: function () {
      st.find.forEach(function (f, k) { if (!done_[k]) mark(k); }); count();
      fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || st.find.map(function (f) { return f.p; }).join(' · ')) + '</div>'; finish(true);
    } };
  };
  STEP.plan = function (st, ctx, done) {
    // st.items: the small questions in the order to solve them; st.extra: questions that are not needed
    // items: strings, or an array of strings that may come in any order (they don't depend on each other)
    var box = ctx.stepBox, finished = false, got = 0, flat = [], grp = [];
    st.items.forEach(function (it, g) { (Array.isArray(it) ? it : [it]).forEach(function (t) { flat.push(t); grp.push(g); }); });
    var all = shuffle(flat.map(function (t, i) { return { t: t, i: i }; }).concat((st.extra || []).map(function (t) { return { t: t, i: -1 }; })));
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || ('Gör en plan: tryck på de små frågorna i den ordning du ska räkna dem.' + ((st.extra || []).length && (ctx.ck || 0) <= 1 ? ' En fråga behövs inte.' : ''))) + '</p>' +
      '<ol class="planlist"></ol><div class="tools alt planopts">' + all.map(function (o) { return '<button type="button" class="toolbtn" data-i="' + o.i + '">' + fmt(o.t) + '</button>'; }).join('') + '</div><div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb'), list = box.querySelector('.planlist');
    var placed = {};
    function curGroup() { for (var i = 0; i < flat.length; i++) if (!placed[i]) return grp[i]; return -1; }
    function place(b) { var i = +b.getAttribute('data-i'); var li = document.createElement('li'); li.innerHTML = fmt(flat[i]); list.appendChild(li); b.disabled = true; b.classList.add('hit'); b.hidden = true; placed[i] = true; got++; }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('.toolbtn'); if (!b || finished || b.disabled) return;
      var i = +b.getAttribute('data-i');
      if (i >= 0 && grp[i] === curGroup()) {
        place(b);
        if (got === flat.length) { fb.innerHTML = '<div class="fb ok pop"><span class="head">Planen är klar! 🗺️</span>' + fmt(st.why || 'Nu räknar du en liten fråga i taget.') + '</div>'; finish(false); }
        else fb.innerHTML = '<div class="fb again pop">Bra! Vilken fråga kan du svara på härnäst?</div>';
      } else if (i < 0) { b.classList.add('miss'); fb.innerHTML = '<div class="fb near pop">' + fmt(st.extraWhy || 'Den frågan behövs inte för att svara på uppgiften.') + '</div>'; }
      else { b.classList.add('miss'); fb.innerHTML = '<div class="fb near pop">' + (got === 0 ? 'Inte först. För den frågan behöver du ett svar som du inte har räknat ut än. Vilken fråga kan du svara på direkt med talen i texten?' : 'Inte än. Vilken fråga kan du svara på nu, med det du just har tagit reda på?') + '</div>'; }
      setTimeout(function () { Array.prototype.forEach.call(box.querySelectorAll('.toolbtn.miss'), function (x) { x.classList.remove('miss'); }); }, 900);
    });
    function finish(helped) { finished = true; Array.prototype.forEach.call(box.querySelectorAll('.toolbtn'), function (b) { b.disabled = true; if (+b.getAttribute('data-i') < 0) b.hidden = true; }); done(helped); }
    return { show: function () {
      for (var i = 0; i < flat.length; i++) if (!placed[i]) place(box.querySelector('.toolbtn[data-i="' + i + '"]'));
      fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || 'Först det du kan räkna direkt, sedan nästa.') + '</div>'; finish(true);
    } };
  };

  STEP.calcs = function (st, ctx, done) {
    // several small calculations, one row per small question from the plan; time rows take a clock time (12.05)
    var box = ctx.stepBox, finished = false, tries = 0, helpedHere = false;
    box.innerHTML = '<p class="sprompt">' + fmt(st.prompt || 'Räkna en liten fråga i taget, uppifrån och ner.') + '</p><div class="crows">' +
      st.rows.map(function (r, i) {
        var inp = r.time ? '<input class="txt small cn" data-r="' + i + '" inputmode="decimal" autocomplete="off" placeholder="t.ex. 9.05">' :
          r.allowNeg ? numInput('cn" data-r="' + i) : '<input class="txt small cn" data-r="' + i + '" inputmode="numeric" pattern="[0-9]*" autocomplete="off">';
        return '<div class="crow"><p class="cq">' + (i + 1) + '. ' + fmt(r.q) + '</p>' + (r.expr ? '<p class="expr">' + fmt(r.expr) + '</p>' : '') + '<label class="ansline">Svar: ' + inp + (r.unit ? ' <span class="unit">' + esc(r.unit) + '</span>' : '') + '</label></div>';
      }).join('') + '</div><div class="row end"><button type="button" class="btn small ccheck">Kolla</button></div><div class="sfb" aria-live="polite"></div>';
    var fb = box.querySelector('.sfb'), inps = box.querySelectorAll('input.cn');
    function val(r, raw) {
      var v = normNum(raw).replace(/[a-zåäö°%]+$/i, '');
      if (r.time) { v = v.replace(/^kl(ockan)?\.?/i, '').replace(/[:,]/, '.'); return /^\d{1,2}\.\d{2}$/.test(v) ? v : null; }
      v = v.replace(',', '.');
      return v === '' || isNaN(+v) ? null : String(+v);
    }
    function check() {
      if (finished) return;
      var first = null, bad = 0, empty = 0;
      st.rows.forEach(function (r, i) {
        var inp = inps[i], v = val(r, inp.value); inp.classList.remove('bad');
        if (!inp.value.trim()) { empty++; return; }
        var ok = v != null && r.answer.map(function (a) { return r.time ? a : String(+normNum(a)); }).indexOf(v) >= 0;
        if (!ok) { bad++; inp.classList.add('bad'); if (!first) first = { r: r, v: v, i: i }; }
      });
      if (empty) { fb.innerHTML = '<div class="fb near pop">Svara på alla rader först (' + empty + ' kvar). Börja uppifrån.</div>'; return; }
      if (!bad) { fb.innerHTML = '<div class="fb ok pop"><span class="head">' + pick(['Rätt! 🎉', 'Snyggt! ⭐', 'Precis! 🚀']) + '</span>' + fmt(st.why || '') + '</div>'; finish(helpedHere); return; }
      tries++;
      var custom = first.v != null && first.r.wrongFeedback && first.r.wrongFeedback[first.v];
      var msg = first.v == null ? (first.r.time ? 'Rad ' + (first.i + 1) + ': skriv klockslaget som 9.05 – timmar, punkt, två siffror.' : 'Rad ' + (first.i + 1) + ': skriv svaret med siffror.') :
        custom || ('Rad ' + (first.i + 1) + ' stämmer inte än. ' + (tries === 1 ? (first.i === 0 ? 'Läs frågan på raden och titta på din modell.' : 'Använd svaret från raden ovanför.') : 'Tryck på **💡 Ledtråd** om du vill ha ett tips.'));
      if (tries >= 3 && first.v != null) {
        var r0 = first.r; inps[first.i].value = r0.time ? r0.answer[0] : fmtNum(r0.answer[0]); inps[first.i].classList.remove('bad'); inps[first.i].disabled = true; helpedHere = true; tries = 0;
        msg = 'Så här blir rad ' + (first.i + 1) + ': **' + (r0.time ? r0.answer[0] : fmtNum(r0.answer[0])) + (r0.unit ? ' ' + r0.unit : '') + '**. Fortsätt med nästa rad!';
        if (Array.prototype.every.call(inps, function (x, k) { return x.disabled || val(st.rows[k], x.value) != null && st.rows[k].answer.map(function (a) { return st.rows[k].time ? a : String(+normNum(a)); }).indexOf(val(st.rows[k], x.value)) >= 0; })) { fb.innerHTML = '<div class="fb ok pop"><span class="head">Klart!</span>' + fmt(st.why || '') + '</div>'; finish(true); return; }
      }
      fb.innerHTML = '<div class="fb near pop">' + fmt(msg) + '</div>';
    }
    box.querySelector('.ccheck').addEventListener('click', check);
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.classList.contains('cn')) { e.preventDefault(); var i = +e.target.getAttribute('data-r'); if (inps[i + 1]) inps[i + 1].focus(); else check(); } });
    function finish(helped) { finished = true; Array.prototype.forEach.call(box.querySelectorAll('button,input'), function (b) { b.disabled = true; }); done(helped); }
    function rowHint() {
      // the first row that is empty or wrong: show its calculation without the result
      var i = 0;
      for (; i < st.rows.length; i++) { var r = st.rows[i], v = val(r, inps[i].value); if (v == null || r.answer.map(function (a) { return r.time ? a : String(+normNum(a)); }).indexOf(v) < 0) break; }
      if (i >= st.rows.length) i = st.rows.length - 1;
      var pp = ctx.q && ctx.q.paper, line = null;
      if (pp && pp.rakna && st.rows.length > 1 && pp.rakna[i]) line = pp.rakna[i];
      else if (pp && pp.rakna && st.rows.length === 1) line = pp.rakna[0];
      if (!line) return st.hint || 'Räkna raderna i ordning. Svaret på en rad behöver du ofta på nästa rad.';
      var k = line.lastIndexOf('='), g = k >= 0 ? line.slice(0, k + 1) + ' ?' : line.replace(/\d+([.,]\d+)?\s*(min|minuter|kr|km)?$/, '?');
      return (st.rows.length === 1 ? 'Börja så här: ' : 'Rad ' + (i + 1) + ': ') + '**' + g + '**';
    }
    return { rowHint: rowHint, show: function () {
      st.rows.forEach(function (r, i) { inps[i].value = r.time ? r.answer[0] : fmtNum(r.answer[0]); inps[i].classList.remove('bad'); });
      fb.innerHTML = '<div class="fb ok pop"><span class="head">Så här:</span>' + fmt(st.why || '') + '</div>'; finish(true);
    } };
  };

  var CK = ['Vad vet jag?', 'Vad söker jag?', 'Rita!', 'Vad är första lilla frågan?', 'Är svaret rimligt?'];
  function paperHTML(p, level) {
    // level 1: the whole solution, 2: the calculations have gaps, 3: headings only – he writes it himself
    function lineGap(t) { var k = t.lastIndexOf('='); if (k < 0) return t.replace(/\d+([.,]\d+)?\s*(min|minuter|kr|km)?$/, '______'); return t.slice(0, k).replace(/\s[×·\/+−-]\s/g, ' ☐ ') + '= ______'; }
    var rows = [['Vet', p.vet], ['Söker', p.soker], ['Rita', p.rita], ['Plan', p.plan], ['Räkna', p.rakna], ['Svar', p.svar], ['Rimligt?', p.kolla]];
    var h = '<div class="paper"><p class="phead">' + (p.compare ? '✏️ Jämför med ditt häfte' : '✏️ Så skriver du i häftet') + '</p>';
    if (level >= 3) return h + '<p class="note">Nu skriver du själv i häftet. Använd rubrikerna:</p><ol class="pheads">' + rows.map(function (r) { return '<li>' + esc(r[0]) + '</li>'; }).join('') + '</ol><p class="note">En rad = en liten fråga. Skriv enheten på varje rad.</p></div>';
    return h + '<dl class="pgrid">' + rows.map(function (r) {
      var v = r[1]; if (v == null) return '';
      var body;
      if (Array.isArray(v)) body = '<ol>' + v.map(function (t) { return '<li>' + fmt(level === 2 && r[0] === 'Räkna' ? lineGap(t) : t) + '</li>'; }).join('') + '</ol>';
      else body = fmt(level === 2 && (r[0] === 'Svar' || r[0] === 'Rimligt?') ? '______' : level === 2 && r[0] === 'Rita' ? String(v).split(':')[0] + ': rita själv i häftet' : v);
      return '<dt>' + esc(r[0]) + '</dt><dd>' + body + '</dd>';
    }).join('') + '</dl>' + (level === 2 ? '<p class="note">Fyll i luckorna när du skriver av i häftet.</p>' : '') + '</div>';
  }

  var STEPNAME = { know: 'Vad vet jag?', mark: 'Vad vet jag?', plan: 'Plan', calcs: 'Räkna', tap: 'Hitta frågan', word: 'Hitta nyckelordet', tool: 'Välj verktyg', numberline: 'Bygg på tallinjen', bar: 'Bygg modellen', table: 'Fyll i tabellen', calc: 'Räkna' };
  function renderMission(q, box, onDone, opts) {
    opts = opts || {};
    var demo = !!q.demo, t0 = Date.now(), helpedAny = !!(opts.resume && opts.resume.helped && !q.demo), idx = -1;
    var sentences = q.sentences || [];
    var panel = '<div class="story">' + (q.title ? '<div class="mtitle">' + fmt(q.title) + '</div>' : '') +
      (sentences.length ? '<p class="sents">' + sentences.map(function (s, i) { return '<button type="button" class="sent" data-s="' + i + '" disabled>' + fmt(s) + '</button>'; }).join(' ') + '</p>' : '') +
      (q.clues ? '<ul class="clues">' + q.clues.map(function (c, i) { return '<li><label><input type="checkbox" class="clue-ck"> <span>' + fmt(c) + '</span></label></li>'; }).join('') + '</ul>' : '') +
      (q.visual ? visual(q.visual) : '') +
      '<div class="row end">' + speakBtn((q.title ? q.title + '. ' : '') + sentences.join(' ') + (q.clues ? ' Ledtrådar: ' + q.clues.join(' ') : '')) + '</div></div>';
    box.innerHTML = panel + '<ol class="msteps" aria-label="Steg"></ol><div class="stepbox"></div><div class="mfoot row between"><span class="note mprog"></span>' + (demo ? '' : '<button type="button" class="btn ghost showme">💡 Ledtråd</button>') + '</div><div class="mdone"></div>';
    var ctx = { panel: box.querySelector('.story'), stepBox: box.querySelector('.stepbox'), sentences: sentences, result: {}, onSent: null, q: q, ck: demo ? Math.min(q.ck || 0, 1) : (q.ck || 0) };
    if (q.paperFirst) box.querySelector('.stepbox').insertAdjacentHTML('beforebegin', '<div class="paper first"><p class="phead">✏️ Häftesuppdrag</p><p>Lös uppgiften <b>i häftet</b> med rubrikerna: <b>Vet – Söker – Rita – Plan – Räkna – Svar – Rimligt?</b></p><p class="note">Skriv sedan bara svaret här i appen.</p></div>');
    box.querySelector('.story').addEventListener('click', function (e) { var b = e.target.closest('.sent'); if (b && ctx.onSent) ctx.onSent(+b.getAttribute('data-s')); });
    Array.prototype.forEach.call(box.querySelectorAll('.clue-ck'), function (c) { c.addEventListener('change', function () { c.closest('li').classList.toggle('used', c.checked); }); });
    var stepsOl = box.querySelector('.msteps');
    var ckMode = demo ? Math.min(q.ck || 0, 1) : (q.ck || 0), ckDone = {}, ckShown = -1, peeks = 0, ckWrong = 0, peekOn = false;
    if (ckMode) { stepsOl.classList.add('pilot'); stepsOl.setAttribute('aria-label', 'Pilotens checklista'); }
    function renderStrip() {
      stepsOl.innerHTML = CK.map(function (n, k) {
        var known = ckMode < 2 || peekOn || ckDone[k] || k === ckShown;
        return '<li class="' + (ckDone[k] ? 'done' : k === ckShown ? 'now' : '') + '">' + esc(known ? n : '?') + '</li>';
      }).join('');
    }
    // In "choose the tool yourself" missions the step names would give the tool away, so later steps stay hidden until the tool is chosen.
    var hideAhead = q.steps[0] && q.steps[0].kind === 'tool' && !q.steps[0].options;
    function stepName(s, i) { return (hideAhead && i > 0 && idx < 1) ? 'Steg ' + (i + 1) : (s.label || STEPNAME[s.kind] || 'Steg'); }
    var current = null, showBtn = box.querySelector('.showme'), stepFin = true, completed = false;
    function guard() { box.classList.add('guard'); setTimeout(function () { box.classList.remove('guard'); }, 450); }
    var finalAns = (function () { var c = q.steps.filter(function (x) { return x.kind === 'calc' || x.kind === 'calcs'; }).pop(); return !c ? [] : c.rows ? c.rows[c.rows.length - 1].answer.map(normNum) : c.answer.map(normNum); })();
    function noAnswer(t) { if (!t) return ''; var n = normNum(String(t).replace(/−/g, '-')); return finalAns.some(function (a) { return new RegExp('(^|[^\\d])' + a.replace('-', '\\-') + '(?![\\d])').test(n); }) ? '' : t; }
    function plainHint(t) { return t ? String(t).replace(/^Inte det ordet\.\s*/, '').replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1**$2**') : ''; }
    function stepHint(st) {
      var H = {
        tap: st.wrong || 'Frågan är meningen som frågar något – ofta slutar den med **?**',
        word: plainHint(st.wrong) || 'Leta efter ordet som berättar vad som händer eller vad vi jämför.',
        tool: st.hint || 'Tallinje: upp och ner, plus och minus. Tabell: många ledtrådar att pussla ihop. Stapelmodell: delar och helhet, eller att jämföra.',
        numberline: noAnswer(st.hint) || 'Läs berättelsen igen: åt vilket håll ska du hoppa, och hur många steg?',
        bar: noAnswer(st.wrong) || 'Läs berättelsen igen: vad är helheten, och vad är delarna? Det du inte vet blir **?**',
        table: 'Börja med ledtråden som säger något säkert. Bocka av den när du har använt den.',
        calc: 'Titta på din modell. Vilket räknesätt visar den? Räkna ett steg i taget.',
        calcs: st.hint || 'Räkna raderna i ordning. Svaret på en rad behöver du ofta på nästa rad.',
        mark: st.hint || 'Leta efter talen i texten – och efter ord som gömmer ett tal, som **fram och tillbaka**, **en vecka** eller **dussin**.',
        know: st.hint || 'Läs meningen där uppgiften står. Handlar den om pengar, tid eller sträcka? Behövs den för frågan?',
        plan: st.hint || 'Vilken fråga kan du svara på direkt, med talen i texten? Den tar du först.'
      };
      return H[st.kind] || 'Läs berättelsen en gång till.';
    }
    function headerOffset() { var t = document.querySelector('.top'); return (t ? t.offsetHeight : 0) + 12; }
    function bringIntoView(el, focusFirst) {
      if (!el) return;
      try { window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.pageYOffset - headerOffset()), behavior: 'smooth' }); } catch (e) { }
      if (focusFirst) { var f = el.querySelector('input:not([disabled]), select:not([disabled]), button:not([disabled])'); if (f) setTimeout(function () { autoFocus(f); }, 350); }
    }
    function next() {
      idx++;
      guard();
      if (ckMode) {
        if (idx > 0 && q.steps[idx - 1].ck && (idx >= q.steps.length || q.steps[idx].ck !== q.steps[idx - 1].ck)) ckDone[q.steps[idx - 1].ck - 1] = true;
        if (idx >= q.steps.length) { ckShown = -1; renderStrip(); }
      } else stepsOl.innerHTML = q.steps.map(function (s, i) { return '<li data-i="' + i + '" class="' + (i < idx ? 'done' : i === idx ? 'now' : '') + '">' + esc(stepName(s, i)) + '</li>'; }).join('');
      if (idx >= q.steps.length) return complete();
      box.querySelector('.mprog').textContent = 'Steg ' + (idx + 1) + ' av ' + q.steps.length;
      var st = q.steps[idx];
      var newCk = ckMode && st.ck && (idx === 0 || q.steps[idx - 1].ck !== st.ck);
      if (!ckMode || !st.ck) return runStep(st, false);
      if (!newCk) { renderStrip(); return runStep(st, false); }
      if (ckMode === 1) { ckShown = st.ck - 1; renderStrip(); return runStep(st, true); }
      askCk(st);
    }
    function askCk(st) {
      // stage 2: he picks the next pilot question from the visible list; stage 3: the list is hidden and shuffled
      ckShown = -1; renderStrip();
      var div = document.createElement('div'); div.className = 'mstep pop ckask'; ctx.stepBox.appendChild(div);
      var order = shuffle([0, 1, 2, 3, 4]), want = st.ck - 1;
      div.innerHTML = '<p class="sprompt">✈️ <b>Vilken fråga ställer piloten nu?</b></p><div class="tools alt ckopts">' +
        order.map(function (k) { return '<button type="button" class="toolbtn ckbtn" data-k="' + k + '">' + esc(CK[k]) + '</button>'; }).join('') + '</div>' +
        '<div class="row"><button type="button" class="btn ghost small ckpeek">👀 Kika på checklistan</button></div>' + '<div class="sfb" aria-live="polite"></div>';
      var fb = div.querySelector('.sfb'), ok = false;
      stepFin = false;
      current = { hint: function () { peeks++; var b = div.querySelector('.ckbtn[data-k="' + want + '"]'); if (b) b.classList.add('hit'); fb.innerHTML = '<div class="fb again pop"><span class="head">💡 Ledtråd</span>Piloten tar checklistan i ordning: ' + esc(CK.join(' → ')) + '</div>'; } };
      if (showBtn) showBtn.hidden = false;
      div.addEventListener('click', function (e) {
        var pk = e.target.closest('.ckpeek');
        if (pk) { peeks++; peekOn = true; renderStrip(); setTimeout(function () { peekOn = false; renderStrip(); }, 2500); return; }
        var b = e.target.closest('.ckbtn'); if (!b || ok) return;
        var k = +b.getAttribute('data-k');
        if (k === want) {
          ok = true; div.classList.remove('ckask'); div.classList.add('ckdone');
          div.innerHTML = '<p class="ckq">✈️ ' + esc(CK[want]) + '</p>';
          ckShown = want; renderStrip(); div.remove(); guard(); runStep(st, true);
        } else {
          ckWrong++; b.classList.add('miss'); setTimeout(function () { b.classList.remove('miss'); }, 900);
          fb.innerHTML = '<div class="fb near pop">' + (ckDone[k] ? 'Den frågan har du redan svarat på. Vad kommer sedan?' : 'Inte än. Vad gör piloten innan dess?') + '</div>';
        }
      });
      if (idx > 0) bringIntoView(div, false);
    }
    function runStep(st, ckHead) {
      var div = document.createElement('div');
      div.className = 'mstep pop'; ctx.stepBox.appendChild(div);
      ctx.stepBox = div; ctx.onSent = null;
      stepFin = false;
      var stepDone = function (helped) {
        if (stepFin) return; stepFin = true;
        if (helped && st.kind !== 'tap') helpedAny = true;
        var b = document.createElement('div'); b.className = 'row end';
        b.innerHTML = '<button type="button" class="btn small nextstep">' + (idx + 1 < q.steps.length ? 'Nästa steg →' : 'Klart! →') + '</button>';
        div.appendChild(b);
        var used = false; b.querySelector('button').addEventListener('click', function () {
          if (used) return; used = true;
          // fold the finished step: keep its model (the next step may need it), hide its controls and the button
          div.classList.add('past'); b.remove();
          var ckh = div.querySelector('.ckq');
          if (ckh) { ckh.classList.add('steptag'); ckh.textContent = '✓ ' + CK[st.ck - 1]; }
          else div.insertAdjacentHTML('afterbegin', '<p class="steptag">✓ ' + esc(stepName(st, idx)) + '</p>');
          ctx.stepBox = box.querySelector('.stepbox'); next();
        });
        try { b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { }
        if (showBtn) showBtn.hidden = true;
      };
      current = STEP[st.kind](st, ctx, stepDone);
      if (ckHead) div.insertAdjacentHTML('afterbegin', '<p class="ckq">✈️ ' + esc(CK[st.ck - 1]) + '</p>');
      var cur = current;
      current.hint = function () { helpedAny = true; if (opts.onMiss && !demo) opts.onMiss({ helped: true }); var f = div.querySelector('.sfb'); if (f) f.innerHTML = '<div class="fb again pop"><span class="head">💡 Ledtråd</span>' + fmt(cur.rowHint ? cur.rowHint() : stepHint(st)) + '</div>'; };
      if (showBtn) showBtn.hidden = false;
      if (idx > 0 && !demo) bringIntoView(div, true);
      if (demo) { setTimeout(function () { if (!stepFin) current.show(); }, 30); }
    }
    function complete() {
      if (completed) return; completed = true;
      if (showBtn) showBtn.hidden = true;
      box.querySelector('.mprog').textContent = '';
      var ms = Date.now() - t0;
      box.querySelector('.mdone').innerHTML = '<div class="fb ok pop"><span class="head">' + (demo ? 'Så löser man den! 💡' : helpedAny ? 'Uppdraget klart! 🎖️' : 'Uppdraget klart – helt själv! 🏅') + '</span>' + fmt(q.explain || '') + '</div>' +
        (q.paper ? paperHTML(q.paperFirst ? Object.assign({ compare: true }, q.paper) : q.paper, demo || q.paperFirst ? 1 : (q.paperLevel || ckMode || 1)) : '');
      var gate = !demo && q.paper && (q.paperFirst || (q.paperLevel || ckMode || 1) >= 2);
      if (gate) box.querySelector('.mdone').insertAdjacentHTML('beforeend', '<label class="pgate"><input type="checkbox" class="pgck"> ✏️ ' + (q.paperFirst ? 'Jag har jämfört med mitt häfte' : 'Jag har skrivit lösningen i häftet') + '</label>');
      onDone(!helpedAny, box.querySelector('.mdone'), ms, undefined, undefined, ckMode ? { peeks: peeks, ckWrong: ckWrong, markWrong: ctx.markWrong || 0 } : null);
      if (gate) {
        var nx = box.querySelector('.nextq'), ckb = box.querySelector('.pgck');
        if (nx) { nx.disabled = true; nx.title = 'Bocka först i rutan ovanför'; }
        var counted = false;
        ckb.addEventListener('change', function () { if (nx) nx.disabled = !ckb.checked; if (ckb.checked && !counted) { counted = true; progress.paperTicks = (progress.paperTicks || 0) + 1; saveProgress(); } });
      }
      try { box.querySelector('.mdone').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { }
    }
    if (showBtn) showBtn.addEventListener('click', function () { if (current && !stepFin && !completed) current.hint(); });
    next();
  }

  // ---------- data loading ----------
  function getJSON(url) { return fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(url); return r.json(); }); }
  function loadManifest() { return manifest ? Promise.resolve(manifest) : getJSON('content/manifest.json').then(function (m) { manifest = m; return m; }); }
  function loadAssignment(id) {
    return loadAssignmentRaw(id).then(function (d) { answerLang = d.answerLang || null; applyTheme(d.subject); return d; });
  }
  function loadAssignmentRaw(id) {
    if (id.indexOf('exam-') === 0) return buildExam(id.slice(5));
    if (cache[id]) return Promise.resolve(cache[id]);
    return loadManifest().then(function (m) {
      var a = m.assignments.filter(function (x) { return x.id === id; })[0];
      if (!a) throw new Error('Hittar inte uppdraget');
      return getJSON(a.file).then(function (d) { cache[id] = d; return d; });
    });
  }

  // ---------- Årsprov: final exams built from every finished or running assignment of the year ----------
  var EKEY = 'ovb-exam-v1', EXAM_PASS = 0.7;
  function examN(sid) { return sid === 'all' ? 30 : 20; }
  function qTexts(q) {
    var t = [q.q, q.explain, q.nudge, q.hint]; (q.options || []).forEach(function (o) { t.push(o); });
    Object.keys(q.wrongFeedback || {}).forEach(function (k) { t.push(q.wrongFeedback[k]); });
    if (q.visual) t.push(q.visual.caption, q.visual.label, q.visual.text);
    return t.filter(function (x) { return x && typeof x === 'string'; });
  }
  function leaksInto(a, b) { return a.type === 'text' && qTexts(b).some(function (t) { return hasAnswer(a, t); }); }
  function pairLeaks(p, q) {
    for (var v = 0; v < 2; v++) {
      var a = v && p.twin ? p.twin : p, b = v && q.twin ? q.twin : q;
      if (leaksInto(a, b) || leaksInto(b, a)) return true;
    }
    return false;
  }
  function examPool(all, sid) {
    var out = [];
    all.list.forEach(function (x) {
      if (x.d.kind === 'missions' || x.d.noExam || !x.d.topics || (sid !== 'all' && x.a.subject !== sid)) return;
      x.d.topics.forEach(function (t) {
        var r = peek(x.a.id + '/' + t.id);
        t.test.forEach(function (q, i) {
          var w = 1; if (r.best == null) w += 2; else if (r.best / t.test.length < 0.7) w += 1; if ((r.missed || []).indexOf(i) >= 0) w += 3;
          out.push({ key: x.a.id + '|' + t.id + '|' + i, aid: x.a.id, w: w, q: Object.assign({}, q, { _lang: x.d.answerLang || null, _src: { aid: x.a.id, tid: t.id, at: x.a.title, tt: t.title } }) });
        });
      });
    });
    return out;
  }
  // an even draw over all assignments; topics that were missed or never practised weigh more; a typed answer is never visible in another picked question
  function drawExam(pool, n) {
    var groups = {}, order = [], chosen = [];
    pool.forEach(function (p) { if (!groups[p.aid]) { groups[p.aid] = []; order.push(p.aid); } groups[p.aid].push(p); });
    order = shuffle(order);
    var guard = 0;
    while (chosen.length < n && guard++ < 5000 && order.some(function (a) { return groups[a].length; })) {
      order.forEach(function (a) {
        var g = groups[a], ok = false;
        while (!ok && g.length && chosen.length < n) {
          var tot = g.reduce(function (s, p) { return s + p.w; }, 0), x = Math.random() * tot, k = 0;
          while (k < g.length - 1 && (x -= g[k].w) >= 0) k++;
          var p = g.splice(k, 1)[0];
          if (!chosen.some(function (c) { return pairLeaks(c.q, p.q); })) { chosen.push(p); ok = true; }
        }
      });
    }
    return chosen;
  }
  function readExamKeys(id) { try { var s = JSON.parse(sessionStorage.getItem(EKEY)); return s && s.id === id && Array.isArray(s.keys) ? s.keys : null; } catch (e) { return null; } }
  function buildExam(sid) {
    return loadAll().then(function (all) {
      var id = 'exam-' + sid, pool = examPool(all, sid), saved = readExamKeys(id), picked = null;
      if (saved) { var byKey = {}; pool.forEach(function (p) { byKey[p.key] = p; }); picked = saved.map(function (k) { return byKey[k]; }); if (picked.some(function (p) { return !p; })) picked = null; }
      if (!picked) {
        picked = drawExam(pool, Math.min(examN(sid), pool.length));
        try { sessionStorage.setItem(EKEY, JSON.stringify({ id: id, keys: picked.map(function (p) { return p.key; }) })); } catch (e) { }
        var br = rec(id + '/mixed'); if (br.burned && br.burned.length) { br.burned = []; saveProgress(); }
      }
      var sub = all.m.subjects.filter(function (x) { return x.id === sid; })[0];
      return { id: id, exam: true, subject: sid, subjectName: sub ? sub.name : 'Alla ämnen', title: 'Årsprov: ' + (sub ? sub.name : 'alla ämnen'), topics: [], mixedTitle: 'Årsprov', mixed: picked.map(function (p) { return p.q; }) };
    });
  }
  function yearName() { return ((manifest || {}).schoolYear || {}).name || 'Läsåret'; }
  function yearEnds() { return ((manifest || {}).schoolYear || {}).ends || 'sommaren'; }
  function examHist(sid) { var h = (progress.exams || {})[sid]; return Array.isArray(h) ? h : []; }
  function pct(r, n) { return n ? Math.round(100 * r / n) : 0; }
  function examCard(all, sid) {
    var pool = examPool(all, sid), id = 'exam-' + sid, hist = examHist(sid), medal = (progress.medals || []).indexOf(id) >= 0;
    var name = sid === 'all' ? 'alla ämnen' : ((all.m.subjects.filter(function (x) { return x.id === sid; })[0] || {}).name || '');
    var n = Math.min(examN(sid), pool.length);
    var h = '<section class="card exam" aria-labelledby="ex-' + sid + '"><h2 id="ex-' + sid + '" style="margin-top:0">' + ico('trophy', 24) + ' Årsprov: ' + esc(name) + (medal ? ' <span class="pill won">🏅 Årets mästare</span>' : '') + '</h2>';
    if (pool.length < 5) return h + '<p class="note">Årsprovet öppnas när det finns minst 5 frågor.</p></section>';
    h += '<p>' + n + ' frågor från alla uppdrag hittills i ' + esc(name) + '. Provet hör till slutet av ' + esc(yearName().toLowerCase()) + ' i ' + esc(yearEnds()) + ', och varje ny vecka läggs till av sig själv. Du kan öva på det redan nu, hur många gånger du vill. Alla försök sparas. Klarar du minst ' + Math.round(EXAM_PASS * 100) + ' % får du en medalj.</p>';
    if (hist.length) {
      var best = hist.reduce(function (m, x) { return Math.max(m, pct(x.r, x.n)); }, 0), last = hist[hist.length - 1];
      h += '<p class="note">' + hist.length + (hist.length === 1 ? ' försök' : ' försök') + ' · bäst ' + best + ' % · senast ' + esc(String(last.t).slice(0, 10)) + ': ' + last.r + ' av ' + last.n + '</p>';
      if (last.w && last.w.length) h += '<p class="note">Öva mer på: ' + last.w.map(function (w) { return w.id ? '<a href="#/a/' + esc(w.id) + (w.tid ? '/t/' + esc(w.tid) + '/learn/0' : '') + '">' + esc(w.n) + '</a>' : esc(w.n); }).join(' · ') + '</p>';
      if (hist.length > 1) h += '<details class="exhist"><summary>Alla försök</summary><ul>' + hist.slice().reverse().map(function (x) { return '<li>' + esc(String(x.t).slice(0, 10)) + ' · ' + x.r + ' av ' + x.n + ' (' + pct(x.r, x.n) + ' %)</li>'; }).join('') + '</ul></details>';
    }
    return h + '<a class="btn wide" href="#/a/' + id + '/mixed">' + (hist.length ? 'Gör årsprovet igen' : 'Starta årsprovet') + ' · ' + n + ' frågor' + ico('arrow', 20) + '</a></section>';
  }
  // ---------- Hela läsåret: every assignment in date order, nothing is ever removed ----------
  function yearOrder(list) {
    return list.slice().sort(function (p, q) {
      var a = p.a.dueDate || '9999', b = q.a.dueDate || '9999';
      return a < b ? -1 : a > b ? 1 : 0; // same day: keep the manifest order (Array.sort is stable)
    });
  }
  function starTotals(x) {
    var st = stationsFor(x.d), got = 0, max = 0, done = st.filter(function (s) { return s.status === 'won'; }).length;
    if (x.d.kind !== 'missions') st.forEach(function (s) { max += 3; if (s.r.best != null) got += starsFor(s.r.best, s.len) || 0; });
    return { st: st, got: got, max: max, done: done };
  }
  function backupCard() {
    return '<section class="card backup"><h2 style="margin-top:0">Spara och flytta framsteg</h2><p class="note">Framstegen sparas i webbläsaren (och i molnet om synk är på). Spara gärna en kopia ibland. Att läsa in en kopia lägger bara till – inget tas bort.</p>' +
      '<div class="stack"><button class="btn secondary wide" type="button" id="bk-save">Spara kopia (fil)</button><label class="btn secondary wide filebtn" for="bk-file">Läs in kopia</label><input id="bk-file" class="sr" type="file" accept=".json,application/json"></div><div id="bk-msg" role="status" aria-live="polite"></div></section>';
  }
  function wireBackup() {
    var sv = app.querySelector('#bk-save'), fi = app.querySelector('#bk-file'), msg = app.querySelector('#bk-msg'); if (!sv || !fi) return;
    sv.addEventListener('click', function () {
      try {
        var d = new Date(), name = 'ovningsbasen-kopia-' + d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + '.json';
        var blob = new Blob([JSON.stringify({ app: 'ovningsbasen', v: 1, saved: d.toISOString(), progress: progress })], { type: 'application/json' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        msg.innerHTML = '<p class="note">Kopian är sparad som ' + esc(name) + '.</p>';
      } catch (e) { msg.innerHTML = '<p class="lostline">Kunde inte spara kopian här.</p>'; }
    });
    fi.addEventListener('change', function () {
      var f = fi.files && fi.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var o = JSON.parse(rd.result), p = o && o.app === 'ovningsbasen' ? o.progress : null;
          if (!p || typeof p !== 'object' || Array.isArray(p) || (p.items && typeof p.items !== 'object')) throw new Error('bad');
          if (!confirm('Läsa in kopian? Den läggs ihop med det som redan finns här. Inget tas bort.')) return;
          var merged = mergeProgress(progress, p); Object.keys(progress).forEach(function (k) { delete progress[k]; }); Object.assign(progress, merged); saveProgress();
          msg.innerHTML = '<p class="note">Klart! Kopian är inläst.</p>'; route();
        } catch (e) { msg.innerHTML = '<p class="lostline">Filen verkar inte vara en kopia från Övningsbasen.</p>'; }
      };
      rd.readAsText(f);
    });
  }
  function viewYear(sid) {
    focusMode(false);
    loadAll().then(function (all) {
      var subj = all.m.subjects.filter(function (s) { return s.id === sid; })[0], html;
      applyTheme(null); renderSide(all, 'year');
      {
        var tot = 0, won = 0, stars = 0, smax = 0;
        all.list.forEach(function (x) { var t = starTotals(x); tot++; if (t.done === t.st.length && t.st.length) won++; stars += t.got; smax += t.max; });
        html = storageBanner() + '<section class="ahead yearhead"><h1>' + ico('cal', 28) + ' ' + esc(yearName()) + ' vecka för vecka</h1><p class="note">' + tot + ' uppdrag hittills · ' + won + ' med medalj · ★ ' + stars + ' av ' + smax + '. Allt sparas, vecka efter vecka, fram till sommarlovet i ' + esc(yearEnds()) + '.</p></section>' + '<section class="card exam locked"><h2 style="margin-top:0">' + ico('lock', 22) + ' Årsprov</h2><p class="note">Årsproven öppnas i slutet av ' + esc(yearName().toLowerCase()) + ', i ' + esc(yearEnds()) + '. Fram till dess samlas veckorna här.</p></section>' +
          '<h2>Ämnen</h2><ul class="later">' + all.m.subjects.filter(function (s) { return all.list.some(function (x) { return x.a.subject === s.id; }); }).map(function (s) {
            var mine = all.list.filter(function (x) { return x.a.subject === s.id; }), d = 0; mine.forEach(function (x) { var t = starTotals(x); if (t.done === t.st.length && t.st.length) d++; });
            return '<li><a class="lrow" href="#/s/' + s.id + '"><span class="tile-ic t-' + s.id + '">' + subjIco(s.id) + '</span><span class="lt"><b>' + esc(s.name) + '</b><span class="lm note">' + mine.length + ' uppdrag</span></span>' + ring(d, mine.length) + '</a></li>';
          }).join('') + '</ul>' + backupCard();
        setView(html); wireBackup(); return;
      }
    }).catch(showError);
  }

  // ---------- views ----------
  function starsFor(best, total) { if (best == null) return ''; var r = best / total; return r >= 0.9 ? 3 : r >= 0.7 ? 2 : r >= 0.5 ? 1 : 0; }
  function starHTML(n, label) {
    if (n === '' || n == null) return '<span class="note">' + (label || 'inte gjort än') + '</span>';
    if (n === 0) return '<span class="note">Öva igen så kommer stjärnorna ✨</span>';
    return '<span class="stars" aria-label="' + n + ' av 3 stjärnor">' + '★★★'.slice(0, n) + '<span class="off">' + '★★★'.slice(n) + '</span></span>';
  }
  function setView(html) { app.innerHTML = html; window.scrollTo(0, 0); try { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); app.focus({ preventScroll: true }); } catch (e) { } }
  function assignmentStatus(a) {
    // a = manifest entry; counts finished tests (needs topic ids, stored on manifest entry as parts)
    var items = (progress.items || {}), done = 0, total = 0;
    Object.keys(items).forEach(function (k) { if (k.indexOf(a.id + '/') === 0 && items[k].best != null) done++; });
    total = a.parts || 0;
    return { done: done, total: total };
  }

  // ---------- cross-device sync (Firestore REST, no SDK). Config in sync-config.js ----------
  var SYNC = window.OVB_SYNC && window.OVB_SYNC.projectId ? window.OVB_SYNC : null;
  var CKEY = 'ovb-sync-code', DKEY = 'ovb-device';
  var syncState = { last: null, err: null, busy: false, again: false };
  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { } }
  function deviceId() { var d = lsGet(DKEY); if (!d) { d = 'd' + Math.random().toString(36).slice(2, 10); lsSet(DKEY, d); } return d; }
  function syncCode() { return lsGet(CKEY); }
  var ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function newCode() {
    var a = new Uint8Array(20), s = '';
    (window.crypto || window.msCrypto).getRandomValues(a);
    for (var i = 0; i < 20; i++) { s += ALPHA[a[i] % 32]; if (i % 4 === 3 && i < 19) s += '-'; }
    return s;
  }
  function cleanCode(s) {
    var c = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0');
    if (c.length !== 20 || /[01IO]/.test(c)) return null;
    return c.match(/.{4}/g).join('-');
  }
  function docUrl(code, write) {
    var u = (SYNC.base || 'https://firestore.googleapis.com/v1') + '/projects/' + SYNC.projectId + '/databases/(default)/documents/progress/' + encodeURIComponent(code) + '?' + (SYNC.apiKey ? 'key=' + encodeURIComponent(SYNC.apiKey) + '&' : '');
    return write ? u + 'updateMask.fieldPaths=data&updateMask.fieldPaths=updated' : u;
  }
  function pull(code) {
    return fetch(docUrl(code), { cache: 'no-store' }).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) return failed(r);
      return r.json().then(function (j) { var v = j.fields && j.fields.data && j.fields.data.stringValue; return v ? JSON.parse(v) : null; });
    });
  }
  function failed(r) {
    return r.text().then(function (t) { var m = ''; try { m = JSON.parse(t).error.message; } catch (e) { m = t.slice(0, 160); } throw new Error(r.status + ' ' + m); }, function () { throw new Error(String(r.status)); });
  }
  function errText(e) {
    var m = e && e.message || '';
    var hint = /^403/.test(m) ? 'Reglerna i Firestore tillåter inte detta än (publicera reglerna).' : /^404/.test(m) ? 'Hittar ingen Firestore-databas i projektet (skapa databasen).' : /^40[01]/.test(m) ? 'Nyckeln eller projekt-id stämmer inte.' : m ? '' : 'Kolla internet och försök igen.';
    return 'Kunde inte nå synk-tjänsten. ' + hint + (m ? ' <span class="note">(' + esc(m) + ')</span>' : '');
  }
  function push(code, p) {
    return fetch(docUrl(code, true), { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { data: { stringValue: JSON.stringify(p) }, updated: { integerValue: String(Date.now()) } } }) })
      .then(function (r) { if (!r.ok) return failed(r); });
  }
  function xpTotal(p) { var t = 0; Object.keys(p.xpBy || {}).forEach(function (k) { t += +p.xpBy[k] || 0; }); return t; }
  function migrateXP(p) { if (!p.xpBy) { p.xpBy = {}; if (p.xp) p.xpBy[deviceId()] = p.xp; } p.xp = xpTotal(p); return p; }
  function addXP(n) { migrateXP(progress); var d = deviceId(); progress.xpBy[d] = (progress.xpBy[d] || 0) + n; progress.xp = xpTotal(progress); }
  function mergeProgress(a, b) {
    a = migrateXP(JSON.parse(JSON.stringify(a || {}))); b = migrateXP(JSON.parse(JSON.stringify(b || {})));
    var out = a;
    Object.keys(b.xpBy).forEach(function (k) { out.xpBy[k] = Math.max(out.xpBy[k] || 0, b.xpBy[k] || 0); });
    out.xp = xpTotal(out);
    var ai = a.items || {}, bi = b.items || {}, items = {};
    Object.keys(ai).concat(Object.keys(bi)).forEach(function (k) {
      if (items[k]) return;
      var x = ai[k] || {}, y = bi[k] || {}, newer = (y.updated || '') > (x.updated || '') ? y : x, m = JSON.parse(JSON.stringify(newer));
      if (x.learned || y.learned) m.learned = true;
      if (x.extraDay || y.extraDay) m.extraDay = (x.extraDay || '') > (y.extraDay || '') ? x.extraDay : y.extraDay;
      if (x.mdone || y.mdone) m.mdone = true;
      if (x.best != null || y.best != null) m.best = Math.max(x.best == null ? -1 : x.best, y.best == null ? -1 : y.best);
      if (!m.times && (x.times || y.times)) { m.times = x.times || y.times; m.self = x.self || y.self; }
      items[k] = m;
    });
    out.items = items;
    out.medals = (a.medals || []).concat((b.medals || []).filter(function (id) { return (a.medals || []).indexOf(id) < 0; }));
    var bNewer = (b.ts || 0) > (a.ts || 0);
    out.pos = bNewer ? Object.assign({}, a.pos, b.pos) : Object.assign({}, b.pos, a.pos);
    if ((b.prefTs || 0) > (a.prefTs || 0)) { out.char = b.char; out.theme = b.theme; }
    out.prefTs = Math.max(a.prefTs || 0, b.prefTs || 0);
    var ax = a.extraToday || {}, bx = b.extraToday || {};
    out.extraToday = (bx.d || '') > (ax.d || '') ? bx : (ax.d === bx.d && (bx.n || 0) > (ax.n || 0) ? bx : ax);
    var as = Array.isArray(a.seenU) ? a.seenU : [], bs = Array.isArray(b.seenU) ? b.seenU : [];
    out.seenU = as.concat(bs.filter(function (i) { return as.indexOf(i) < 0; }));
    var aa = Array.isArray(a.seenA) ? a.seenA : [], ba = Array.isArray(b.seenA) ? b.seenA : [];
    out.seenA = aa.concat(ba.filter(function (i) { return aa.indexOf(i) < 0; }));
    var ae = a.exams && typeof a.exams === 'object' ? a.exams : {}, be = b.exams && typeof b.exams === 'object' ? b.exams : {}, ex = {};
    Object.keys(ae).concat(Object.keys(be)).forEach(function (k) {
      if (ex[k]) return; var seen = {};
      ex[k] = (Array.isArray(ae[k]) ? ae[k] : []).concat(Array.isArray(be[k]) ? be[k] : []).filter(function (h) { if (!h || !h.t || seen[h.t]) return false; seen[h.t] = 1; return true; }).sort(function (p, q) { return p.t < q.t ? -1 : 1; }).slice(-40);
    });
    out.exams = ex;
    out.ts = Math.max(a.ts || 0, b.ts || 0);
    return out;
  }
  var pushTimer;
  function schedulePush() { if (!SYNC || !syncCode()) return; clearTimeout(pushTimer); pushTimer = setTimeout(function () { syncNow(); }, 1500); }
  function writeLocal() { try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch (e) { } renderRank(); }
  function syncNow() {
    var code = syncCode();
    if (!SYNC || !code) return Promise.resolve(false);
    if (syncState.busy) { syncState.again = true; return Promise.resolve(false); }
    syncState.busy = true;
    var before = JSON.stringify(progress);
    return pull(code).then(function (remote) {
      if (remote) { var merged = mergeProgress(progress, remote); Object.keys(progress).forEach(function (k) { delete progress[k]; }); Object.assign(progress, merged); writeLocal(); }
      return push(code, progress);
    }).then(function () {
      syncState.last = new Date(); syncState.err = null;
      return JSON.stringify(progress) !== before;
    }, function (e) { syncState.err = e && e.message || 'fel'; return false; })
      .then(function (changed) {
        syncState.busy = false;
        if (syncState.again) { syncState.again = false; schedulePush(); }
        return changed;
      });
  }
  function calmRoute() { var h = location.hash; return !/\/(learn|test|retry|mixed)/.test(h); }
  function syncAndRefresh() { syncNow().then(function (changed) { if (changed && calmRoute() && !/^#\/sync/.test(location.hash)) route(); }); }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') syncAndRefresh(); });

  function hhmm(d) { return d ? ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) : ''; }
  function syncLink(code) { return location.href.split('#')[0] + '#/sync/' + code; }
  function viewSync(joinCode) {
    focusMode(false);
    loadAll().then(function (all) { renderSide(all, 'sync'); });
    var code = syncCode(), html = '<h1>🔄 Synka mellan enheter</h1>';
    if (!SYNC) {
      setView(html + '<div class="card"><p>Synk är inte påslagen än. Framsteg sparas bara på den här enheten.</p></div>'); return;
    }
    if (joinCode) {
      var c = cleanCode(joinCode);
      if (!c) { setView(html + '<div class="card"><p>Koden ser inte rätt ut. Kolla att du har hela länken.</p><a class="btn" href="#/sync">Tillbaka</a></div>'); return; }
      setView(html + '<div class="card"><p class="lead">Vill du koppla den här enheten till synk-koden?</p><p class="code">' + c + '</p>' +
        '<p class="note">Poäng och klara tester från båda enheterna slås ihop. Inget försvinner.</p>' +
        '<div class="stack"><button class="btn wide" type="button" id="join">Ja, koppla</button><a class="btn secondary wide" href="#/">Avbryt</a></div><div id="msg" aria-live="polite"></div></div>');
      app.querySelector('#join').addEventListener('click', function () {
        var b = this; b.disabled = true; app.querySelector('#msg').innerHTML = '<p class="note">Kopplar…</p>';
        pull(c).then(function (remote) {
          if (!remote) { app.querySelector('#msg').innerHTML = '<p class="lostline">Hittar ingen sparning för den koden.</p>'; b.disabled = false; return; }
          lsSet(CKEY, c); lsSet('ovb-sync-off', '');
          return syncNow().then(function () { location.replace('#/sync'); });
        }).catch(function (e) { app.querySelector('#msg').innerHTML = '<p class="lostline">' + errText(e) + '</p>'; b.disabled = false; });
      });
      return;
    }
    if (!code) {
      setView(html + '<div class="card"><p class="lead">Framsteg sparas nu bara på den här enheten.</p><p>Slå på synk så finns poäng, medaljer och klara tester på alla enheter.</p>' +
        '<button class="btn wide" type="button" id="create">Slå på synk</button><div id="msg" aria-live="polite"></div></div>' +
        '<div class="card"><h2 style="margin-top:0">Har du redan en kod?</h2><p class="note">Skriv koden från den andra enheten (eller öppna synk-länken där).</p>' +
        '<input class="txt" id="codein" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="Synk-kod"><div class="row end" style="margin-top:10px"><button class="btn" type="button" id="go">Koppla</button></div></div>');
      app.querySelector('#create').addEventListener('click', function () {
        var b = this, c = newCode(); b.disabled = true;
        push(c, progress).then(function () { lsSet(CKEY, c); lsSet('ovb-sync-off', ''); syncState.last = new Date(); viewSync(); })
          .catch(function (e) { app.querySelector('#msg').innerHTML = '<p class="lostline">' + errText(e) + '</p>'; b.disabled = false; });
      });
      app.querySelector('#go').addEventListener('click', function () {
        var c = cleanCode(app.querySelector('#codein').value);
        if (!c) { alert('Koden ska ha 20 tecken, till exempel ABCD-EFGH-JKLM-NPQR-STUV.'); return; }
        location.hash = '#/sync/' + c;
      });
      return;
    }
    var link = syncLink(code);
    setView(html + '<div class="card"><p class="lead">✅ Synk är på för den här enheten.</p>' +
      '<p class="note" id="st">' + (syncState.err ? '⚠️ Senaste försöket misslyckades – försöker igen nästa gång.' : syncState.last ? 'Senast synkad ' + hhmm(syncState.last) : 'Synkar…') + '</p>' +
      '<button class="btn secondary" type="button" id="now">Synka nu</button></div>' +
      '<div class="card"><h2 style="margin-top:0">Lägg till en enhet</h2><p>Öppna den här länken på den andra enheten (skicka den till dig själv eller använd AirDrop):</p>' +
      '<p class="code">' + code + '</p><div class="stack">' +
      (navigator.share ? '<button class="btn wide" type="button" id="share">Dela länken</button>' : '') +
      '<button class="btn ' + (navigator.share ? 'secondary ' : '') + 'wide" type="button" id="copy">Kopiera länken</button></div><div id="msg" aria-live="polite"></div>' +
      '<p class="note">Håll koden hemlig – den som har den kan se och ändra framstegen.</p></div>' +
      '<details class="card"><summary>Koppla från den här enheten</summary><p class="note">Framstegen finns kvar här och i molnet, men den här enheten slutar synka.</p><button class="btn secondary" type="button" id="off">Koppla från</button></details>');
    var st = function () { var e = app.querySelector('#st'); if (e) e.textContent = syncState.err ? '⚠️ Kunde inte synka just nu. Kolla internet.' : 'Senast synkad ' + hhmm(syncState.last); };
    if (!syncState.last) syncNow().then(st);
    app.querySelector('#now').addEventListener('click', function () { syncNow().then(st); });
    app.querySelector('#copy').addEventListener('click', function () {
      var done = function () { app.querySelector('#msg').innerHTML = '<p class="note">Länken är kopierad ✓</p>'; };
      if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, function () { prompt('Kopiera länken:', link); });
      else prompt('Kopiera länken:', link);
    });
    var sh = app.querySelector('#share'); if (sh) sh.addEventListener('click', function () { navigator.share({ title: 'Övningsbasen – synk', url: link }).catch(function () { }); });
    app.querySelector('#off').addEventListener('click', function () { lsSet(CKEY, ''); lsSet('ovb-sync-off', '1'); syncState.last = null; viewSync(); });
  }

  // ---------- progress helpers (read-only peek never creates records) ----------
  function peek(id) { return ((progress.items || {})[id]) || {}; }
  function bestLine(best, total) { return best != null ? ' <span class="note">· Bästa: ' + best + ' av ' + total + '</span>' : ''; }
  var selected = {}; // station the child tapped on the map this visit (aid -> station id)
  function setPos(aid, sid) { progress.pos = progress.pos || {}; if (progress.pos[aid] !== sid) { progress.pos[aid] = sid; saveProgress(); } selected[aid] = sid; }

  // ---------- dates ----------
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function parseDate(s) { if (!s) return null; var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function daysLeft(a) { var d = parseDate(a.dueDate); return d ? Math.round((d - today()) / 864e5) : null; }
  function isPast(a) { var n = daysLeft(a); return n != null && n < 0; }
  function dueChip(a) {
    if (!a.due) return a.week ? '<span class="pill">' + esc(a.week) + '</span>' : '';
    var n = daysLeft(a), when = n == null || n < 0 ? '' : n === 0 ? ' · i dag!' : n === 1 ? ' · i morgon' : ' · om ' + n + ' dagar';
    return '<span class="pill due' + (n != null && n >= 0 && n <= 2 ? ' soon' : '') + '">' + esc(a.dueLabel || 'Läxa') + ' ' + esc(a.due) + when + '</span>';
  }

  // ---------- stations: one per Del, then the mixed test ----------
  // an assignment marked "done": true in manifest.json was finished before the app existed: it counts as completed with full stars
  function isPreDone(id) { return !!((manifest || {}).assignments || []).filter(function (a) { return a.id === id && a.done; }).length; }
  function stationsFor(d) {
    var pre = isPreDone(d.id), miss = d.kind === 'missions', list = d.topics.map(function (t, i) {
      var r = peek(d.id + '/' + t.id), len = t.test.length; if (pre) r = { best: len, learned: true, shown: true }; var tested = r.best != null;
      var won = tested && (miss || r.best / len >= 0.7 || !!r.practiced);
      return { id: t.id, n: i + 1, title: t.title, len: len, learnLen: t.learn.length, r: r, kind: 'topic',
        status: won ? 'won' : tested ? 'lost' : r.learned ? 'learning' : 'new' };
    });
    if (d.mixed && d.mixed.length) {
      var r = peek(d.id + '/mixed'), len = d.mixed.length; if (pre) r = { best: len, learned: true, shown: true }; var tested = r.best != null, won = tested && (miss || r.best / len >= 0.7 || !!r.practiced);
      list.push({ id: 'mixed', title: miss ? (d.mixedTitle || 'Välj verktyg själv') : 'Blandat test', len: len, r: r, kind: 'mixed', status: won ? 'won' : tested ? 'lost' : 'new' });
    }
    return list;
  }
  function allWon(st) { return st.every(function (s) { return s.status === 'won'; }); }
  function currentIdx(aid, st, useSel) {
    var sel = useSel ? selected[aid] : null, want = sel || (progress.pos || {})[aid], i = -1;
    st.forEach(function (s, k) { if (s.id === want) i = k; });
    if (i >= 0 && (sel || st[i].status !== 'won')) return i;
    for (var k = 0; k < st.length; k++) { var j = (i + 1 + k) % st.length; if (st[j].status !== 'won') return j; }
    return st.length; // goal
  }
  function actions(d, s) {
    var base = '#/a/' + d.id + (s.kind === 'mixed' ? '/mixed' : '/t/' + s.id), miss = d.kind === 'missions';
    var test = s.kind === 'mixed' ? base : base + '/test', learn = base + '/learn/0', missed = (s.r.missed || []).length;
    var testLbl = s.kind === 'mixed' ? (miss ? 'Starta' : 'Starta blandat test') + ' · ' + s.len + (miss ? ' uppdrag' : ' frågor') : (miss ? 'Uppdrag · ' + s.len + ' st' : 'Testa dig · ' + s.len + ' frågor');
    if (s.status === 'new' && s.kind === 'topic') return { main: ['Lär dig · ' + s.learnLen + ' kort', learn], more: [['Hoppa direkt till ' + (miss ? 'uppdragen' : 'testet'), test]] };
    if (s.status === 'new' || s.status === 'learning') return { main: [testLbl, test], more: s.kind === 'topic' ? [['Lär dig igen', learn]] : [] };
    if (d.noExam && s.status !== 'new' && s.status !== 'learning') return { main: ['✈️ Till Pilotens checklista', '#/a/matte-flersteg'], more: [] };
    if (s.status === 'lost') return { main: [missed ? 'Öva på det du missade (' + missed + ')' : 'Gör testet igen', missed ? base + '/retry' : test], more: (s.kind === 'topic' ? [['Repetera Lär dig', learn]] : []).concat(missed ? [['Gör hela testet igen', test]] : []), lost: true };
    return { main: [(miss ? 'Gör uppdragen igen' : 'Gör testet igen'), test], more: s.kind === 'topic' ? [['Lär dig igen', learn]] : [], again: true };
  }
  function statusLine(d, s) {
    var r = s.r, miss = d.kind === 'missions';
    if (s.status === 'new') return '<span class="note">Inte startad</span>';
    if (s.status === 'learning') return '<span class="note">Lär dig klar · ' + (miss ? 'uppdragen' : 'testet') + ' kvar</span>';
    if (d.noExam && s.status !== 'learning') return '<span class="note">📋 Gjord · ' + ((r.first ? r.first.right : r.best)) + ' av ' + s.len + ' rätt</span>';
    if (s.status === 'lost') return '<span class="lostline">' + r.best + ' av ' + s.len + ' · öva mer här</span>';
    if (miss) return '<span class="note">Klara · helt själv ' + r.best + ' av ' + s.len + '</span>';
    return starHTML(starsFor(r.best, s.len) || 2) + ' <span class="note">' + r.best + ' av ' + s.len + (r.practiced && r.best / s.len < 0.7 ? ' · övat' : '') + '</span>';
  }

  // ---------- art: one flat, rounded style (icons, captain, submarine) ----------
  var ICONS = {
    pie: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9h9"/>',
    mathsym: '<path d="M7 3.8v6.4M3.8 7h6.4M14 7h6.4M4.6 14.6l5 5M9.6 14.6l-5 5M14 17h6.4"/><circle cx="17.2" cy="14" r=".9" fill="currentColor"/><circle cx="17.2" cy="20" r=".9" fill="currentColor"/>',
    atom: '<ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.8 8.2l-2.1 5.5-5.5 2.1 2.1-5.5z"/>',
    hangar: '<path d="M3 20V10l9-6 9 6v10"/><path d="M8 20v-6h8v6"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    speech: '<path d="M4 5h16v11H10l-6 4z"/>',
    cards: '<rect x="3" y="7" width="13" height="13" rx="2"/><path d="M8 4h11a2 2 0 0 1 2 2v11"/>',
    blocks: '<rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/><rect x="8" y="3" width="8" height="8" rx="1.5"/>',
    clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 12l2 2 4-4"/>',
    repeat: '<path d="M4 11a8 8 0 0 1 14-5l2 2M20 4v4h-4M20 13a8 8 0 0 1-14 5l-2-2M4 20v-4h4"/>',
    medal: '<circle cx="12" cy="15" r="6"/><path d="M8.5 3 12 9l3.5-6"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    map: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9a4.5 4.5 0 0 0 1 9z"/>',
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M7.5 15h9"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6M10 17h4"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'
  };
  function ico(name, size, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" width="' + (size || 22) + '" height="' + (size || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  var SUBJ = { matte: 'mathsym', engelska: 'speech', svenska: 'book', no: 'atom', so: 'compass' };
  // the flags of Sweden and Britain for the language subjects (drawn, so they look the same on every device)
  var flagN = 0;
  function flagSVG(size, body) {
    var h = size || 22, w = Math.round(h * 1.5), id = 'flg' + (++flagN);
    return '<svg class="ic flag" width="' + w + '" height="' + h + '" viewBox="0 0 60 40" aria-hidden="true"><defs><clipPath id="' + id + '"><rect width="60" height="40" rx="5"/></clipPath></defs><g clip-path="url(#' + id + ')">' + body + '</g><rect x=".75" y=".75" width="58.5" height="38.5" rx="4.5" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="1.5"/></svg>';
  }
  function flagUK(size) {
    return flagSVG(size, '<rect width="60" height="40" fill="#1F3A8A"/><path d="M0 0L60 40M60 0L0 40" stroke="#fff" stroke-width="8"/><path d="M0 0L60 40M60 0L0 40" stroke="#D2263A" stroke-width="3"/><path d="M30 0V40M0 20H60" stroke="#fff" stroke-width="13"/><path d="M30 0V40M0 20H60" stroke="#D2263A" stroke-width="7.5"/>');
  }
  function flagSE(size) {
    return flagSVG(size, '<rect width="60" height="40" fill="#006AA7"/><rect x="18" width="8.5" height="40" fill="#FECC02"/><rect y="15.75" width="60" height="8.5" fill="#FECC02"/>');
  }
  function subjIco(id, size) {
    var h = size ? Math.round(size * 0.8) : 18;
    return id === 'engelska' ? flagUK(h) : id === 'svenska' ? flagSE(h) : ico(SUBJ[id] || 'book', size || 25);
  }
  function asgIcoName(a, d) { if (d && d.kind === 'missions') return 'blocks'; if (/^glosor/i.test(a.title || '')) return 'cards'; return SUBJ[a.subject] || 'book'; }
  function tile(a, d, size) { var n = asgIcoName(a, d); return '<span class="tile-ic t-' + esc(a.subject || 'x') + '">' + (n === SUBJ[a.subject] ? subjIco(a.subject, size || 22) : ico(n, size || 22)) + '</span>'; }
  function ring(done, total) {
    var r = 16, c = 2 * Math.PI * r, f = total ? done / total : 0;
    return '<svg class="ring" width="40" height="40" viewBox="0 0 40 40" role="img" aria-label="' + done + ' av ' + total + ' klara"><circle cx="20" cy="20" r="' + r + '" fill="none" stroke="#E3EAF2" stroke-width="4"/>' +
      (done ? '<circle cx="20" cy="20" r="' + r + '" fill="none" stroke="#3BB37A" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + (c * f).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 20 20)"/>' : '') +
      '<text x="20" y="24" text-anchor="middle" font-size="11" font-weight="600" fill="#5B6475" font-family="Lexend, sans-serif">' + done + '/' + total + '</text></svg>';
  }

  // the captain: rank shows on cap and shoulders, medals on the chest; pose = rest | cheer | think
  function rankIdx(xp) { var k = 0; for (var i = 0; i < RANKS.length; i++) if (xp >= RANKS[i][0]) k = i; return k; }
  // ---------- Hangaren: characters (unlocked by medals) and worlds/themes (unlocked by rank) ----------
  var CHARS = [
    { id: 'kapten', name: 'Sjökapten', medals: 0, body: '#1B3A6B', dark: '#0F2547', skin: '#F6CBA6' },
    { id: 'pilot', name: 'Pilot', medals: 1, body: '#7A4E2B', dark: '#4A2E17', skin: '#F6CBA6' },
    { id: 'lokforare', name: 'Lokförare', medals: 2, body: '#2F5DA8', dark: '#14295A', skin: '#F6CBA6' },
    { id: 'astronaut', name: 'Astronaut', medals: 3, body: '#B9C8DD', dark: '#5A6B85', skin: '#F6CBA6' },
    { id: 'upptackare', name: 'Upptäckare', medals: 4, body: '#A8955A', dark: '#5F5128', skin: '#F6CBA6' },
    { id: 'robot', name: 'Robot', medals: 6, body: '#3E5A7A', dark: '#223650', skin: '#B9C6D6' }
  ];
  var THEMES = [
    { id: 'sea', name: 'Hav', what: 'Ubåt', xp: 0, art: 'linear-gradient(180deg,#45AAD6,#145B8E 55%,#082A4D)' },
    { id: 'sky', name: 'Himmel', what: 'Flygplan', xp: 100, art: 'linear-gradient(180deg,#2A74C6,#86C6F1 70%,#BDE3F8)' },
    { id: 'rail', name: 'Räls', what: 'Tåg', xp: 250, art: 'linear-gradient(180deg,#2A1B5E,#4B2C85 40%,#8A4BA8 75%,#D9778F)' },
    { id: 'space', name: 'Rymd', what: 'Raket', xp: 500, art: 'linear-gradient(180deg,#070B24,#10163D 50%,#2B2266)' },
    { id: 'ship', name: 'Skepp', what: 'Segelfartyg', xp: 900, art: 'linear-gradient(180deg,#8FE0DC,#3DB9C8 40%,#137391)' }
  ];
  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function charOpen(c) { return medalCount() >= c.medals; }
  function themeOpen(t) { return (progress.xp || 0) >= t.xp; }
  function curChar() { var c = byId(CHARS, progress.char); return c && charOpen(c) ? c : CHARS[0]; }
  function favTheme() { var t = byId(THEMES, progress.theme); return t && themeOpen(t) ? t.id : null; }
  function openIds() {
    var out = [];
    THEMES.forEach(function (t) { if (themeOpen(t)) out.push('t:' + t.id); });
    CHARS.forEach(function (c) { if (charOpen(c)) out.push('c:' + c.id); });
    return out;
  }
  function unseenIds() { var seen = Array.isArray(progress.seenU) ? progress.seenU : []; return openIds().filter(function (i) { return seen.indexOf(i) < 0 && i !== 't:sea' && i !== 'c:kapten'; }); }
  function unlockName(i) { return (i.charAt(0) === 't' ? 'världen ' : 'figuren ') + (byId(i.charAt(0) === 't' ? THEMES : CHARS, i.slice(2)) || {}).name; }
  // the head part of a character inside the round window of a vehicle (local coords: window centre 140,64, glass radius 15)
  function winHead(id) {
    var face = '<circle cx="140" cy="69" r="8" fill="#F6CBA6"/>';
    var eyes = '<circle cx="137" cy="70" r="1.2" fill="#14213D"/><circle cx="143" cy="70" r="1.2" fill="#14213D"/><path d="M137.5 73 Q140 75 142.5 73" stroke="#14213D" stroke-width="1.2" fill="none" stroke-linecap="round"/>';
    if (id === 'pilot') return face + '<path d="M131 64 Q131 52 140 52 Q149 52 149 64 Q140 61 131 64Z" fill="#8A5A2B"/><rect x="131" y="59" width="18" height="2.4" fill="#3A2A1A"/><circle cx="136" cy="59.5" r="3.2" fill="#3A2A1A"/><circle cx="136" cy="59.5" r="2" fill="#8FD3EA"/><circle cx="144" cy="59.5" r="3.2" fill="#3A2A1A"/><circle cx="144" cy="59.5" r="2" fill="#8FD3EA"/>' + eyes;
    if (id === 'lokforare') return face + '<path d="M131 64 Q132 53 140 53 Q148 53 149 64Z" fill="#2F5DA8"/><rect x="131" y="62" width="18" height="3" rx="1" fill="#14295A"/><circle cx="140" cy="59.5" r="2" fill="#FFC94A"/>' + eyes;
    if (id === 'astronaut') return face + '<path d="M132 66 Q132 58 140 58 Q148 58 148 66 Q144 62 140 62 Q136 62 132 66Z" fill="#7A4A2A"/>' + eyes + '<circle cx="140" cy="64" r="12.5" fill="none" stroke="#E9EEF5" stroke-width="3"/>';
    if (id === 'upptackare') return face + '<ellipse cx="140" cy="62" rx="12.5" ry="3" fill="#C9A56B"/><path d="M133 62 Q133 52 140 52 Q147 52 147 62Z" fill="#D9B97E"/><rect x="133" y="58.5" width="14" height="2.6" fill="#7A4A2A"/>' + eyes;
    if (id === 'robot') return '<rect x="131" y="56" width="18" height="17" rx="4" fill="#B9C6D6"/><rect x="133.5" y="59" width="13" height="9" rx="3" fill="#1F3350"/><circle cx="137" cy="63" r="1.8" fill="#5FE3E3"/><circle cx="143" cy="63" r="1.8" fill="#5FE3E3"/><path d="M137 66.5 H143" stroke="#5FE3E3" stroke-width="1" stroke-linecap="round"/><path d="M140 56 V53" stroke="#8FA2B8" stroke-width="1.6"/>';
    return face + '<path d="M131 64 Q132 54 140 54 Q148 54 149 64 Z" fill="#fff"/><rect x="131" y="62" width="18" height="3.5" rx="1.5" fill="#1B3A6B"/>' + eyes;
  }
  // head + hat for the big figure (viewBox 120x140, head centre 60,62)
  function figHat(id, rk, gold, navy, dark) {
    if (id === 'pilot') return '<path d="M32 52 Q29 20 60 19 Q91 20 88 52 Q60 40 32 52 Z" fill="#8A5A2B"/><path d="M31 46 Q24 60 33 70 L41 58 Z" fill="#7A4E26"/><path d="M89 46 Q96 60 87 70 L79 58 Z" fill="#7A4E26"/><rect x="30" y="36" width="60" height="5" rx="2" fill="#3A2A1A"/>' +
      '<circle cx="47" cy="36" r="8.5" fill="#3A2A1A"/><circle cx="47" cy="36" r="6" fill="#8FD3EA"/><circle cx="73" cy="36" r="8.5" fill="#3A2A1A"/><circle cx="73" cy="36" r="6" fill="#8FD3EA"/><path d="M43 33 Q45 31 48 31" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M69 33 Q71 31 74 31" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/>';
    if (id === 'lokforare') return '<path d="M31 46 Q32 20 60 19 Q88 20 89 46 Z" fill="#2F5DA8"/><path d="M46 22 Q43 34 44 45 M60 19 V45 M74 22 Q77 34 76 45" stroke="#E9EEF5" stroke-width="2.2" fill="none"/><rect x="29" y="40" width="62" height="8" rx="3" fill="#14295A"/>' +
      '<path d="M34 47 Q60 58 86 47 Q85 53 60 56 Q35 53 34 47 Z" fill="#14295A"/><circle cx="60" cy="44" r="5.5" fill="' + gold + '"/><circle cx="60" cy="44" r="2.2" fill="#14295A"/>';
    if (id === 'astronaut') return '<path d="M33 58 Q33 31 60 30 Q87 31 87 58 Q78 42 60 42 Q42 42 33 58 Z" fill="#7A4A2A"/>';
    if (id === 'upptackare') return '<ellipse cx="60" cy="42" rx="44" ry="10" fill="#C9A56B"/><path d="M36 42 Q36 17 60 16 Q84 17 84 42 Z" fill="#D9B97E"/><rect x="36" y="33" width="48" height="8" fill="#7A4A2A"/><path d="M34 44 Q60 52 86 44" stroke="#A98A52" stroke-width="2" fill="none"/>';
    // kapten: rank shows on the cap
    var h = '<path d="M31 44 Q33 20 60 19 Q87 20 89 44 Z" fill="' + (rk >= 3 ? navy : '#fff') + '"/>';
    h += '<rect x="30" y="39" width="60" height="9" rx="3" fill="' + (rk >= 3 ? dark : navy) + '"/>';
    if (rk >= 3) h += '<rect x="30" y="41" width="60" height="1.8" fill="' + gold + '"/>' + (rk >= 5 ? '<rect x="30" y="44.4" width="60" height="1.8" fill="' + gold + '"/>' : '');
    h += '<path d="M34 47 Q60 57 86 47 Q85 53 60 56 Q35 53 34 47 Z" fill="' + dark + '"/>';
    if (rk >= 3) h += '<path d="M34 47 Q60 57 86 47" fill="none" stroke="' + gold + '" stroke-width="1.6"/>';
    return h + (rk >= 7 ? '<path d="M60 23.5l2 4 4.4.6-3.2 3.1.8 4.4-4-2.1-4 2.1.8-4.4-3.2-3.1 4.4-.6z" fill="' + gold + '"/>' : '<circle cx="60" cy="30" r="5.5" fill="' + gold + '"/>');
  }
  function robotHead(pose) {
    var c = '#5FE3E3', s = '<rect x="52" y="84" width="16" height="14" rx="3" fill="#8FA2B8"/><circle cx="31" cy="62" r="7" fill="#8FA2B8"/><circle cx="89" cy="62" r="7" fill="#8FA2B8"/>' +
      '<rect x="30" y="33" width="60" height="54" rx="13" fill="#B9C6D6"/><rect x="37" y="44" width="46" height="34" rx="9" fill="#1F3350"/><path d="M60 33 V20" stroke="#8FA2B8" stroke-width="4" stroke-linecap="round"/><circle cx="60" cy="15" r="5.5" fill="#FFC94A"/>';
    if (pose === 'cheer') s += '<path d="M43 61 Q49 52 55 61 M65 61 Q71 52 77 61" fill="none" stroke="' + c + '" stroke-width="3.4" stroke-linecap="round"/><path d="M48 67 Q60 80 72 67 Z" fill="' + c + '"/>';
    else if (pose === 'think') s += '<circle cx="49" cy="58" r="5.5" fill="' + c + '"/><circle cx="71" cy="58" r="3.4" fill="' + c + '"/><path d="M51 70 L69 67" stroke="' + c + '" stroke-width="3" stroke-linecap="round"/>';
    else s += '<circle cx="49" cy="58" r="5.5" fill="' + c + '"/><circle cx="71" cy="58" r="5.5" fill="' + c + '"/><circle cx="50.6" cy="56.4" r="1.6" fill="#fff"/><circle cx="72.6" cy="56.4" r="1.6" fill="#fff"/><rect x="50" y="67" width="20" height="4" rx="2" fill="' + c + '" fill-opacity=".85"/>';
    return s;
  }
  function cadetSVG(rk, medals, size, pose, ch) {
    var C = byId(CHARS, ch) || curChar();
    var s = '', gold = '#FFC94A', navy = C.body, dark = C.dark, ink = '#14213D', skin = C.skin;
    if (pose === 'cheer') s += '<path d="M38 110 Q22 96 18 72" fill="none" stroke="' + navy + '" stroke-width="11" stroke-linecap="round"/><path d="M82 110 Q98 96 102 72" fill="none" stroke="' + navy + '" stroke-width="11" stroke-linecap="round"/><circle cx="18" cy="67" r="6.5" fill="' + skin + '"/><circle cx="102" cy="67" r="6.5" fill="' + skin + '"/>';
    s += '<path d="M28 140 Q28 100 60 98 Q92 100 92 140 Z" fill="' + navy + '"/><path d="M50 99 L60 114 L70 99 Z" fill="#fff"/>';
    s += '<circle cx="60" cy="122" r="2.4" fill="' + gold + '"/><circle cx="60" cy="132" r="2.4" fill="' + gold + '"/>';
    if (pose !== 'cheer') {
      var thin = rk <= 3 ? rk : rk - 4, thick = rk >= 4;
      [[29, 101], [73, 101]].forEach(function (p) {
        s += '<rect x="' + p[0] + '" y="' + p[1] + '" width="18" height="8" rx="3" fill="' + (rk ? dark : gold) + '"/>';
        var x = p[0] + 3;
        if (thick) { s += '<rect x="' + x + '" y="' + (p[1] + 2) + '" width="4" height="4" fill="' + gold + '"/>'; x += 6; }
        for (var i = 0; i < thin; i++) { s += '<rect x="' + x + '" y="' + (p[1] + 2) + '" width="2" height="4" fill="' + gold + '"/>'; x += 3.5; }
      });
    }
    var cols = ['#FF7A59', '#3BB37A', '#5FC2E3'];
    for (var m = 0; m < Math.min(medals, 3); m++) {
      var mx = 68 + m * 7;
      s += '<rect x="' + (mx - 2.5) + '" y="111" width="5" height="6" fill="' + cols[m] + '"/><circle cx="' + mx + '" cy="121" r="3.2" fill="' + gold + '"/>';
    }
    if (medals > 3) s += '<text x="90" y="134" font-size="9" font-family="Lexend,sans-serif" font-weight="700" fill="' + gold + '" text-anchor="end">+' + (medals - 3) + '</text>';
    var arm = '<path d="M86 116 Q86 100 74 93" fill="none" stroke="' + navy + '" stroke-width="11" stroke-linecap="round"/><circle cx="71" cy="89" r="6.5" fill="' + skin + '"/>';
    if (C.id === 'robot') {
      s += robotHead(pose);
    } else {
      s += '<rect x="53" y="84" width="14" height="16" rx="4" fill="#E9B48C"/><circle cx="33" cy="64" r="6" fill="#F0BC95"/><circle cx="87" cy="64" r="6" fill="#F0BC95"/>';
      s += '<circle cx="60" cy="62" r="27" fill="' + skin + '"/>';
      if (C.id === 'kapten' || C.id === 'astronaut') s += '<path d="M34 58 Q34 48 41 46 L39 62 Z" fill="#7A4A2A"/><path d="M86 58 Q86 48 79 46 L81 62 Z" fill="#7A4A2A"/>';
      s += figHat(C.id, rk, gold, navy, dark);
      if (pose === 'cheer') {
        s += '<path d="M45.5 66 Q49 61 52.5 66" fill="none" stroke="' + ink + '" stroke-width="2.6" stroke-linecap="round"/><path d="M67.5 66 Q71 61 74.5 66" fill="none" stroke="' + ink + '" stroke-width="2.6" stroke-linecap="round"/>';
        s += '<circle cx="42" cy="74" r="4.5" fill="#FF8F7A" fill-opacity=".45"/><circle cx="78" cy="74" r="4.5" fill="#FF8F7A" fill-opacity=".45"/><path d="M50 75 Q60 90 70 75 Z" fill="#8A2F2F"/>';
      } else if (pose === 'think') {
        s += '<ellipse cx="51" cy="63" rx="3" ry="3.6" fill="' + ink + '"/><ellipse cx="73" cy="63" rx="3" ry="3.6" fill="' + ink + '"/><circle cx="52" cy="61.8" r="1" fill="#fff"/><circle cx="74" cy="61.8" r="1" fill="#fff"/>';
        s += '<circle cx="42" cy="74" r="4.5" fill="#FF8F7A" fill-opacity=".45"/><path d="M54 79 Q60 77 66 80" fill="none" stroke="' + ink + '" stroke-width="2.4" stroke-linecap="round"/>';
      } else {
        s += '<ellipse cx="49" cy="65" rx="3.2" ry="4" fill="' + ink + '"/><ellipse cx="71" cy="65" rx="3.2" ry="4" fill="' + ink + '"/><circle cx="50.2" cy="63.5" r="1.1" fill="#fff"/><circle cx="72.2" cy="63.5" r="1.1" fill="#fff"/>';
        s += '<circle cx="42" cy="74" r="4.5" fill="#FF8F7A" fill-opacity=".45"/><circle cx="78" cy="74" r="4.5" fill="#FF8F7A" fill-opacity=".45"/><path d="M52 77 Q60 84 68 77" fill="none" stroke="' + ink + '" stroke-width="2.6" stroke-linecap="round"/>';
      }
      if (C.id === 'astronaut') s += '<circle cx="60" cy="62" r="35" fill="#8FD3EA" fill-opacity=".16" stroke="#E9EEF5" stroke-width="6"/><path d="M37 44 Q43 33 55 30" stroke="#fff" stroke-opacity=".85" stroke-width="3.4" fill="none" stroke-linecap="round"/><rect x="38" y="93" width="44" height="10" rx="5" fill="#C9D5E3"/>';
    }
    if (pose === 'think') s += arm;
    return '<svg class="cadet" viewBox="0 0 120 140" width="' + size + '" height="' + Math.round(size * 140 / 120) + '" role="img" aria-label="Din figur (' + C.name.toLowerCase() + '): ' + RANKS[rk][1] + (medals ? ', ' + medals + (medals === 1 ? ' medalj' : ' medaljer') : '') + '">' + s + '</svg>';
  }
  // the submarine, with the captain looking out of the big window
  function subSVG(w, label) {
    return '<svg class="sub" width="' + w + '" height="' + Math.round(w * 0.55) + '" viewBox="0 0 200 110" ' + (label ? 'role="img" aria-label="' + esc(label) + '"' : 'aria-hidden="true"') + '>' +
      '<path d="M26 58 L8 44 Q4 42 4 48 V82 Q4 88 8 86 L26 72 Z" fill="#E89A2E"/>' +
      '<rect x="80" y="16" width="50" height="34" rx="12" fill="#FFC94A"/><rect x="88" y="24" width="12" height="9" rx="3" fill="#8FD3EA"/>' +
      '<path d="M118 16 V5 H130" fill="none" stroke="#14395F" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="20" y="38" width="160" height="60" rx="30" fill="#FFC94A"/><path d="M20 70 H180 Q180 98 150 98 H50 Q20 98 20 70 Z" fill="#F2AE3C"/>' +
      '<path d="M46 46 H112" stroke="#FFE19A" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="56" cy="66" r="9" fill="#E9EEF5"/><circle cx="56" cy="66" r="6" fill="#5FC2E3"/><circle cx="86" cy="66" r="9" fill="#E9EEF5"/><circle cx="86" cy="66" r="6" fill="#5FC2E3"/>' +
      '<circle cx="110" cy="54" r="1.6" fill="#E39B2E"/><circle cx="110" cy="84" r="1.6" fill="#E39B2E"/>' +
      captainWin(140, 64, 20) +
      '<circle cx="178" cy="66" r="3" fill="#FFF3C4"/></svg>';
  }

  // ---------- subject themes: each subject gets its own vehicle, scenery and colours ----------
  var THEME_OF = { matte: 'sea', engelska: 'sky', svenska: 'rail', no: 'space', so: 'ship' };
  var THEME_BAR = { sea: '#0B2E55', sky: '#2B2F6B', rail: '#3B1F6B', space: '#0F2D2A', ship: '#5A3A0A' };
  var THEME_TXT = {
    sea: { unit: 'm', vehicle: 'Ubåten', won: 'Skattkistan är öppen – du fick en medalj!', wait: 'Skattkistan öppnas när alla stationer är klara' },
    sky: { unit: 'km', vehicle: 'Flygplanet', won: 'Du har landat – du fick en medalj!', wait: 'Planet landar när alla stationer är klara' },
    rail: { unit: 'km', vehicle: 'Tåget', won: 'Tåget är framme – du fick en medalj!', wait: 'Tåget är framme när alla stationer är klara' },
    space: { unit: 'km', vehicle: 'Raketen', won: 'Du har landat på planeten – du fick en medalj!', wait: 'Raketen landar när alla stationer är klara' },
    ship: { unit: 'km', vehicle: 'Skeppet', won: 'Du hittade ön – du fick en medalj!', wait: 'Ön dyker upp när alla stationer är klara' }
  };
  function themeOf(sid) { return favTheme() || THEME_OF[sid] || 'sea'; }
  function applyTheme(sid) {
    var t = themeOf(sid);
    document.body.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', THEME_BAR[t]);
  }
  // the captain looking out of a round window, centred on (cx, cy) with radius r
  function captainWin(cx, cy, r, ch) {
    var k = r / 20;
    return '<g transform="translate(' + (cx - 140 * k).toFixed(2) + ' ' + (cy - 64 * k).toFixed(2) + ') scale(' + k.toFixed(3) + ')">' +
      '<circle cx="140" cy="64" r="20" fill="#E9EEF5"/><circle cx="140" cy="64" r="15" fill="#8FD3EA"/>' + winHead(ch || curChar().id) +
      '<path d="M128 57 Q131 51 138 50" stroke="#fff" stroke-opacity=".85" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>';
  }
  function vehicleWrap(w, inner, label) {
    return '<svg class="sub" width="' + w + '" height="' + Math.round(w * 0.55) + '" viewBox="0 0 200 110" ' + (label ? 'role="img" aria-label="' + esc(label) + '"' : 'aria-hidden="true"') + '>' + inner + '</svg>';
  }
  function planeSVG(w, label) {
    return vehicleWrap(w,
      '<path d="M10 36 L42 54 V72 L10 74 Z" fill="#D94E26"/><path d="M14 72 L50 68 L50 80 L22 84 Z" fill="#E8643A"/>' +
      '<path d="M96 66 L66 100 H100 L128 66 Z" fill="#D94E26"/>' +
      '<path d="M22 62 Q22 42 52 42 H152 Q186 42 190 62 Q186 82 152 82 H52 Q22 82 22 62 Z" fill="#F2663C"/>' +
      '<path d="M28 70 H186 Q180 82 152 82 H52 Q32 82 28 70 Z" fill="#FFE6D5"/><path d="M40 62 H100" stroke="#FFB08A" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="62" cy="60" r="6" fill="#E9EEF5"/><circle cx="62" cy="60" r="4" fill="#8FD3EA"/><circle cx="84" cy="60" r="6" fill="#E9EEF5"/><circle cx="84" cy="60" r="4" fill="#8FD3EA"/>' +
      captainWin(128, 60, 15) +
      '<circle cx="190" cy="62" r="6" fill="#FFC94A"/><ellipse cx="192" cy="62" rx="4" ry="24" fill="#14395F" fill-opacity=".55"/>' +
      '<path d="M60 36 L72 28 H104 L116 36 Z" fill="#D94E26"/>', label);
  }
  function trainSVG(w, label) {
    var wheel = function (x) { return '<circle cx="' + x + '" cy="84" r="11" fill="#2B2140"/><circle cx="' + x + '" cy="84" r="6.5" fill="#C9BFD9"/><circle cx="' + x + '" cy="84" r="2.5" fill="#7E3BB5"/>'; };
    return vehicleWrap(w,
      '<rect x="0" y="94" width="200" height="5" rx="2" fill="#4A3F5C"/>' +
      '<path d="M146 18 H170 L166 28 H150 Z" fill="#2B2140"/><rect x="150" y="26" width="16" height="22" fill="#2B2140"/>' +
      '<circle cx="158" cy="12" r="6" fill="#fff" fill-opacity=".8"/><circle cx="146" cy="5" r="4.5" fill="#fff" fill-opacity=".55"/>' +
      '<rect x="66" y="44" width="116" height="38" rx="10" fill="#D64550"/><rect x="66" y="64" width="116" height="7" fill="#FFC94A"/>' +
      '<circle cx="176" cy="58" r="5" fill="#FFE19A"/><path d="M178 82 L198 94 H178 Z" fill="#3B1D5E"/>' +
      '<rect x="18" y="26" width="64" height="56" rx="6" fill="#E85D68"/><rect x="12" y="18" width="76" height="11" rx="4" fill="#3B1D5E"/>' +
      '<rect x="18" y="64" width="64" height="7" fill="#FFC94A"/>' +
      captainWin(50, 50, 14) + wheel(44) + wheel(88) + wheel(150), label);
  }
  function rocketSVG(w, label) {
    return vehicleWrap(w,
      '<path d="M40 48 Q2 62 40 76 Q30 62 40 48 Z" fill="#FF7A59"/><path d="M40 54 Q14 62 40 70 Q34 62 40 54 Z" fill="#FFC94A"/>' +
      '<path d="M52 44 L36 20 L84 44 Z" fill="#3BB37A"/><path d="M52 80 L36 104 L84 80 Z" fill="#3BB37A"/>' +
      '<path d="M40 62 Q40 40 84 40 H136 Q186 44 198 62 Q186 80 136 84 H84 Q40 84 40 62 Z" fill="#E9EEF5"/>' +
      '<path d="M138 40 Q184 44 198 62 Q184 80 138 84 Z" fill="#FF7A59"/><rect x="60" y="40" width="8" height="44" fill="#3BB37A"/>' +
      '<path d="M46 52 H130" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-opacity=".7"/>' +
      captainWin(104, 62, 17), label);
  }
  function shipSVG(w, label) {
    return vehicleWrap(w,
      '<rect x="95" y="10" width="5" height="68" fill="#5A3A1A"/><rect x="145" y="22" width="5" height="56" fill="#5A3A1A"/>' +
      '<path d="M100 14 Q142 34 100 66 Z" fill="#FFF3D6" stroke="#E3CFA3" stroke-width="2"/><path d="M92 20 Q56 40 92 62 Z" fill="#FFF3D6" stroke="#E3CFA3" stroke-width="2"/>' +
      '<path d="M150 28 Q182 42 150 62 Z" fill="#FFF3D6" stroke="#E3CFA3" stroke-width="2"/>' +
      '<path d="M96 6 L118 11 L96 16 Z" fill="#FF7A59"/>' +
      '<path d="M178 72 L198 62" stroke="#5A3A1A" stroke-width="4" stroke-linecap="round"/><path d="M180 70 L196 64 L184 56 Z" fill="#FFF3D6" stroke="#E3CFA3" stroke-width="1.5"/>' +
      '<path d="M14 72 H186 L164 100 H40 Z" fill="#8B5A2B"/><path d="M10 68 H190 L186 76 H14 Z" fill="#A86B34"/>' +
      '<path d="M30 88 H170" stroke="#6B3F1A" stroke-width="2" stroke-opacity=".5"/>' +
      captainWin(100, 87, 11) +
      '<path d="M0 100 Q12 94 24 100 T48 100 T72 100 T96 100 T120 100 T144 100 T168 100 T192 100 V110 H0 Z" fill="#1B8FA8" fill-opacity=".92"/>', label);
  }
  var VEHICLE = { sea: subSVG, sky: planeSVG, rail: trainSVG, space: rocketSVG, ship: shipSVG };
  function vehicleFor(sid, w, label) { return (VEHICLE[themeOf(sid)] || subSVG)(w, label); }
  // the goal at the end of the map (84 x 67)
  function goalSVG(sid, won) {
    var t = themeOf(sid);
    if (t === 'sea') return chestSVG(won);
    var spark = won ? '<path d="M70 4v9M65.5 8.5h9" stroke="#FFE08A" stroke-width="2.2" stroke-linecap="round"/><path d="M9 12v6M6 15h6" stroke="#FFE08A" stroke-width="1.8" stroke-linecap="round"/>' : '';
    var open = '<svg class="chest" width="84" height="67" viewBox="0 0 80 64" aria-hidden="true"><ellipse cx="40" cy="60" rx="38" ry="4" fill="#000" fill-opacity=".25"/>', body = '';
    if (t === 'sky') {
      body = '<rect x="4" y="52" width="72" height="8" rx="3" fill="#3A4256"/><path d="M10 56 H70" stroke="#fff" stroke-width="2" stroke-dasharray="7 5"/>' +
        '<rect x="34" y="22" width="12" height="30" fill="#E9EEF5"/><rect x="28" y="12" width="24" height="12" rx="3" fill="' + (won ? '#FFF3C4' : '#9FB3C8') + '" stroke="#E9EEF5" stroke-width="3"/><rect x="26" y="8" width="28" height="5" rx="2" fill="#F2663C"/>' +
        '<path d="M40 8 V-1" stroke="#E9EEF5" stroke-width="2"/>' + (won ? '<path d="M40 0 L53 3.5 L40 7 Z" fill="#FFC94A"/>' : '');
    } else if (t === 'rail') {
      body = '<rect x="2" y="55" width="76" height="6" rx="2" fill="#6A5A8A"/><rect x="10" y="26" width="60" height="30" fill="#F4E4C8"/><path d="M5 28 L40 10 L75 28 Z" fill="#B04A5A"/>' +
        '<rect x="34" y="38" width="12" height="18" rx="1" fill="#6B3F1A"/><rect x="14" y="34" width="14" height="11" rx="1" fill="' + (won ? '#FFE19A' : '#8FB0CC') + '"/><rect x="52" y="34" width="14" height="11" rx="1" fill="' + (won ? '#FFE19A' : '#8FB0CC') + '"/>' +
        '<circle cx="40" cy="22" r="5.5" fill="#fff" stroke="#3B1D5E" stroke-width="1.5"/><path d="M40 18.5V22l2.5 1.5" stroke="#3B1D5E" stroke-width="1.5" fill="none" stroke-linecap="round"/>' +
        '<path d="M40 10 V1" stroke="#E9EEF5" stroke-width="2"/>' + (won ? '<path d="M40 1 L53 4.5 L40 8 Z" fill="#FFC94A"/>' : '');
    } else if (t === 'space') {
      body = '<ellipse cx="40" cy="38" rx="37" ry="9" fill="none" stroke="#FFC94A" stroke-width="3" transform="rotate(-14 40 38)" stroke-opacity=".9"/>' +
        '<circle cx="40" cy="38" r="22" fill="' + (won ? '#3BB37A' : '#2F8A63') + '"/><circle cx="31" cy="31" r="6" fill="#2E9A66" fill-opacity=".9"/><circle cx="47" cy="45" r="5" fill="#2E9A66" fill-opacity=".9"/><circle cx="50" cy="31" r="3" fill="#7FE0AD" fill-opacity=".7"/>' +
        '<path d="M18 38 Q40 52 62 38" fill="none" stroke="#FFC94A" stroke-width="3" stroke-linecap="round" transform="rotate(-14 40 38)" stroke-opacity=".9"/>' +
        (won ? '<path d="M52 20 V4" stroke="#E9EEF5" stroke-width="2"/><path d="M52 4 L66 8 L52 12 Z" fill="#FFC94A"/>' : '');
    } else { // ship: an island
      body = '<path d="M4 58 Q14 38 40 38 Q66 38 76 58 Z" fill="#F2D49B"/><path d="M0 56 Q10 52 20 56 T40 56 T60 56 T80 56 V64 H0 Z" fill="#1B8FA8" fill-opacity=".95"/>' +
        '<path d="M46 40 Q52 28 48 14" stroke="#8B5A2B" stroke-width="4" fill="none" stroke-linecap="round"/>' +
        '<path d="M48 14 Q36 4 28 12 Q40 10 48 14Z" fill="#3BB37A"/><path d="M48 14 Q60 4 68 12 Q56 10 48 14Z" fill="#3BB37A"/><path d="M48 14 Q44 2 52 0 Q52 8 48 14Z" fill="#2E9A66"/>' +
        (won ? '<circle cx="26" cy="48" r="3.5" fill="#FFC94A"/><circle cx="33" cy="51" r="3" fill="#FFD45C"/><circle cx="20" cy="51" r="3" fill="#FFD45C"/>' : '<path d="M22 44 l9 9 M31 44 l-9 9" stroke="#E8503A" stroke-width="3.2" stroke-linecap="round"/>');
    }
    return open + body + spark + '</svg>';
  }
  function marker(sid) { return vehicleFor(sid, 96); }
  function chestSVG(open) {
    return '<svg class="chest" width="84" height="67" viewBox="0 0 80 64" aria-hidden="true"><ellipse cx="40" cy="60" rx="38" ry="4" fill="#000" fill-opacity=".25"/>' +
      (open ? '<path d="M6 30 Q6 4 40 2 Q74 4 74 30 Z" fill="#A86B34" transform="translate(0 -14)"/><circle cx="28" cy="24" r="6" fill="#FFD45C"/><circle cx="40" cy="21" r="7" fill="#FFC94A"/><circle cx="52" cy="24" r="6" fill="#FFD45C"/>' : '') +
      '<rect x="6" y="28" width="68" height="32" rx="5" fill="#8B5A2B"/>' +
      (open ? '' : '<path d="M6 32 Q6 8 40 8 Q74 8 74 32 Z" fill="#A86B34"/>') +
      '<rect x="18" y="' + (open ? 28 : 9) + '" width="5" height="' + (open ? 32 : 51) + '" fill="#FFC94A" fill-opacity=".85"/><rect x="57" y="' + (open ? 28 : 9) + '" width="5" height="' + (open ? 32 : 51) + '" fill="#FFC94A" fill-opacity=".85"/>' +
      '<rect x="6" y="28" width="68" height="6" fill="#FFC94A"/><rect x="34" y="26" width="12" height="15" rx="2.5" fill="#FFC94A"/><circle cx="40" cy="33" r="2" fill="#6B3F1A"/>' +
      '<path d="M68 2v8M64 6h8" stroke="#FFE08A" stroke-width="2" stroke-linecap="round"/></svg>';
  }
  function medalCount() { return (progress.medals || []).length; }
  // rank progress as a depth gauge (1 point = 1 metre)
  function xpBar() {
    var xp = progress.xp || 0, r = rankOf(xp), n = nextRank(xp);
    var pct = n ? Math.max(6, Math.round(100 * (xp - r[0]) / (n[0] - r[0]))) : 100;
    return '<div class="gauge"><div class="gtop"><b>' + r[1] + '</b><span>' + (n ? (n[0] - xp) + ' m kvar till ' + n[1] : 'Högsta graden!') + '</span></div>' +
      '<div class="gbar" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' +
      '<div class="gfoot"><span>' + (r[0] === 0 ? 'Ytan' : esc(r[1]) + ' · ' + r[0] + ' m') + '</span><span>' + (medalCount() ? ico('medal', 14) + ' ' + medalCount() + ' · ' : '') + (n ? esc(n[1]) + ' · ' + n[0] + ' m' : xp + ' m') + '</span></div></div>';
  }
  function awardMedal(aid) {
    progress.medals = progress.medals || [];
    if (progress.medals.indexOf(aid) >= 0) return false;
    progress.medals.push(aid); saveProgress(); return true;
  }

  // ---------- side navigation (big, always there outside lessons) ----------
  function loadAll() {
    return loadManifest().then(function (m) {
      return Promise.all(m.assignments.map(function (a) { return loadAssignmentRaw(a.id).then(function (d) { return { a: a, d: d }; }, function () { return null; }); }))
        .then(function (list) { return { m: m, list: list.filter(Boolean) }; });
    });
  }
  function isDone(x) { return allWon(stationsFor(x.d)); }
  function renderSide(all, active) {
    var side = document.getElementById('side'); if (!side) return;
    var h = '';
    all.m.subjects.forEach(function (s) {
      var fresh = all.list.some(function (x) { return x.a.subject === s.id && isNewA(x); });
      var any = all.list.some(function (x) { return x.a.subject === s.id; });
      if (!any && active !== s.id) return; // subjects without any homework stay hidden
      h += '<a class="navi' + (active === s.id ? ' on' : '') + (any ? '' : ' dim') + '" data-s="' + s.id + '" href="#/s/' + s.id + '"' + (active === s.id ? ' aria-current="page"' : '') + '><span class="ni">' + subjIco(s.id) + '</span><span class="nl">' + esc(s.name) + '</span>' + (fresh ? '<span class="nb">Nytt!</span>' : '') + '</a>';
    });
    if (SHOW_HANGAR) h += '<a class="navi' + (active === 'hangar' ? ' on' : '') + '" data-s="hangar" href="#/hangar"' + (active === 'hangar' ? ' aria-current="page"' : '') + '><span class="ni">' + ico('hangar') + '</span><span class="nl">Hangaren</span></a>';
    h += '<a class="navi' + (active === 'year' ? ' on' : '') + '" data-s="year" href="#/year/all"' + (active === 'year' ? ' aria-current="page"' : '') + '><span class="ni">' + ico('cal') + '</span><span class="nl">' + esc(yearName()) + '</span></a>';
    var sb = document.querySelector('.synk'); if (sb) { sb.hidden = !SYNC; sb.classList.toggle('on', !!(SYNC && syncCode())); }
    side.innerHTML = h;
    var on = side.querySelector('.on');
    if (on && side.scrollWidth > side.clientWidth + 2) { var d = on.getBoundingClientRect().left - side.getBoundingClientRect().left; side.scrollLeft += d - 16; }
  }
  function focusMode(on) {
    document.body.classList.toggle('focus', !!on);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', on ? '#0B2E55' : THEME_BAR[document.body.getAttribute('data-theme')] || '#0B2E55');
  }

  // ---------- Start: one next step, then "Sen" and "Repetera" ----------
  function sortActive(list) {
    return list.filter(function (x) { return !isPast(x.a) && !isDone(x); }).sort(function (p, q) {
      var a = daysLeft(p.a), b = daysLeft(q.a); a = a == null ? 999 : a; b = b == null ? 999 : b; return a - b;
    });
  }
  function viewHome() {
    focusMode(false);
    loadAll().then(function (all) {
      renderSide(all, 'home');
      var act = sortActive(all.list), next = act[0];
      var html = storageBanner() + '<section class="sea-hero"><span class="rays" aria-hidden="true"></span>' +
        '<span class="bubs" aria-hidden="true"><i></i><i></i><i></i></span>' +
        '<div class="hero-top"><div class="hero-sub bob">' + vehicleFor(null, 180, 'Ditt fordon med din figur') + '</div>' +
        '<p class="speech"><b>Hej, kadett!</b><span>' + (next ? 'Dags för nästa dyk.' : 'Allt är klart just nu. Snyggt jobbat!') + '</span></p></div>' +
        xpBar() + '</section>';
      if (next) {
        var st = stationsFor(next.d), ci = currentIdx(next.a.id, st), s = st[ci] || st[0], ac = actions(next.d, s);
        var subj = all.m.subjects.filter(function (x) { return x.id === next.a.subject; })[0] || {};
        var segs = st.map(function (x, i) { return '<i class="' + (x.status === 'won' ? 'won' : i === ci ? 'cur' : '') + '"></i>'; }).join('');
        html += '<section class="card nextcard" aria-labelledby="nx"><div class="nxhead">' + tile(next.a, next.d, 24) +
          '<div><p class="kicker">Nästa dyk · ' + esc(subj.name || '') + '</p><h1 id="nx">' + esc(next.a.title) + '</h1></div></div>' +
          '<p class="nxchip">' + dueChip(next.a) + '</p>' +
          '<div class="segs"><span class="segbar" aria-hidden="true">' + segs + '</span><span class="note">' + (s.kind === 'mixed' ? esc(s.title) : 'Station ' + s.n + ' av ' + st.length + ': ' + esc(s.title)) + '</span></div>' +
          '<a class="btn wide big" href="' + ac.main[1] + '">' + esc(ac.main[0]) + ico('arrow', 20) + '</a>' +
          '<p class="nxmore"><a class="more" href="#/a/' + next.a.id + '">' + ico('map', 18) + ' Visa kartan</a></p></section>';
      }
      var later = act.slice(1);
      if (later.length) {
        html += '<h2>Snart</h2><ul class="later">' + later.map(function (x) {
          var st = stationsFor(x.d), done = st.filter(function (s) { return s.status === 'won'; }).length;
          return '<li><a class="lrow" href="#/a/' + x.a.id + '">' + tile(x.a, x.d) + '<span class="lt"><b>' + esc(x.a.title) + '</b><span class="lm">' + dueChip(x.a) + '</span></span>' + ring(done, st.length) + '</a></li>';
        }).join('') + '</ul>';
      }
      var weak = [], old = [];
      all.list.forEach(function (x) {
        stationsFor(x.d).forEach(function (s) { if (s.status === 'lost') weak.push({ x: x, s: s }); });
        if (isPast(x.a) || isDone(x)) old.push(x);
      });
      if (weak.length || old.length) {
        html += '<details class="card rep"><summary>' + ico('repeat', 20) + ' Repetera <span class="note">(' + (weak.length + old.length) + ')</span></summary>' +
          (weak.length ? '<p class="note" style="margin-top:10px">Öva mer på:</p><ul class="later">' + weak.map(function (w) {
            var ac = actions(w.x.d, w.s);
            return '<li><a class="lrow" href="' + ac.main[1] + '">' + tile(w.x.a, w.x.d) + '<span class="lt"><b>' + esc(w.s.title) + '</b><span class="lm note">' + esc(w.x.a.title) + ' · ' + w.s.r.best + ' av ' + w.s.len + '</span></span><span aria-hidden="true">›</span></a></li>';
          }).join('') + '</ul>' : '') +
          (old.length ? '<p class="note" style="margin-top:10px">Tidigare uppdrag:</p><ul class="later">' + old.map(function (x) {
            return '<li><a class="lrow" href="#/a/' + x.a.id + '">' + tile(x.a, x.d) + '<span class="lt"><b>' + esc(x.a.title) + '</b><span class="lm note">' + esc(x.a.week || '') + (isDone(x) ? ' · medalj klar' : '') + '</span></span><span aria-hidden="true">›</span></a></li>';
          }).join('') + '</ul>' : '') + '</details>';
      }
      html += '<p class="yrlink"><a class="more" href="#/year/all">' + ico('cal', 18) + ' ' + esc(yearName()) + ' vecka för vecka och årsprov</a></p>';
      setView(html);
    }).catch(showError);
  }

  // ---------- subject: banner + task bar + route map ----------
  // ---------- Hangaren: pick your world (unlocked by rank) and your character (unlocked by medals) ----------
  function viewHangar() {
    focusMode(false);
    loadAll().then(function (all) {
      renderSide(all, 'hangar');
      var xp = progress.xp || 0, med = medalCount(), rk = rankIdx(xp), fav = favTheme(), cc = curChar();
      var fresh = unseenIds();
      var html = storageBanner() + '<section class="hangar"><h1>' + ico('hangar', 28) + ' Hangaren</h1>' +
        '<p class="lead">Välj din figur och din värld. Du låser upp fler när du övar: världar med meter, figurer med medaljer.</p>' +
        '<div class="hangprev" aria-hidden="true"><div class="hp-art" style="background:' + (fav ? byId(THEMES, fav).art : 'linear-gradient(180deg,#45AAD6,#145B8E 55%,#082A4D)') + '">' + vehicleFor(null, 150) + '</div>' + cadetSVG(rk, med, 96, 'cheer') + '</div>' +
        '<p class="note hangnow">Din figur: <b>' + esc(cc.name) + '</b> · Din värld: <b>' + (fav ? esc(byId(THEMES, fav).name) : 'automatisk') + '</b></p>' +
        '<p class="sr" id="hangsay" role="status" aria-live="polite"></p>' +
        '<h2>Din värld</h2><p class="note">Automatiskt rekommenderas: då syns vilket ämne du övar. Du kan redan se Himmel, Räls, Rymd och Skepp i några ämnen – när du låser upp en värld kan du välja den i alla ämnen.</p><div class="picks" role="group" aria-label="Välj värld">';
      html += '<button type="button" class="pick' + (!fav ? ' sel' : '') + '" data-kind="theme" data-id="auto" aria-pressed="' + (!fav) + '"><span class="pk-art pk-auto" aria-hidden="true">' + ico('repeat', 34) + '</span><span class="pk-t"><b>Automatiskt</b><span>Varje ämne har sin egen värld</span>' + (!fav ? '<em class="pk-on">Vald</em>' : '') + '</span></button>';
      THEMES.forEach(function (t) {
        var open = xp >= t.xp, on = fav === t.id;
        html += '<button type="button" class="pick' + (on ? ' sel' : '') + (open ? '' : ' locked') + '" data-kind="theme" data-id="' + t.id + '" aria-pressed="' + on + '"' + (open ? '' : ' aria-disabled="true"') + '>' +
          '<span class="pk-art" style="background:' + t.art + '" aria-hidden="true">' + VEHICLE[t.id](84) + '</span>' +
          '<span class="pk-t"><b>' + esc(t.name) + '</b><span>' + esc(t.what) + '</span>' +
          (on ? '<em class="pk-on">Vald</em>' : open ? (fresh.indexOf('t:' + t.id) >= 0 ? '<em class="pk-new">Ny!</em>' : '') : '<em class="pk-lock">' + ico('lock', 14) + ' Ännu ' + (t.xp - xp) + ' m<span class="sr">. Låst. Du behöver ' + (t.xp - xp) + ' meter till.</span></em>') + '</span></button>';
      });
      html += '</div><h2>Din figur</h2><p class="note">Du får en medalj när alla delar i ett uppdrag är klara.</p><div class="picks" role="group" aria-label="Välj figur">';
      CHARS.forEach(function (c) {
        var open = med >= c.medals, on = cc.id === c.id, left = c.medals - med;
        html += '<button type="button" class="pick' + (on ? ' sel' : '') + (open ? '' : ' locked') + '" data-kind="char" data-id="' + c.id + '" aria-pressed="' + on + '"' + (open ? '' : ' aria-disabled="true"') + '>' +
          '<span class="pk-art pk-char" aria-hidden="true">' + cadetSVG(rk, med, 70, 'rest', c.id) + '</span>' +
          '<span class="pk-t"><b>' + esc(c.name) + '</b>' +
          (on ? '<em class="pk-on">Vald</em>' : open ? (fresh.indexOf('c:' + c.id) >= 0 ? '<em class="pk-new">Ny!</em>' : '') : '<em class="pk-lock">' + ico('lock', 14) + ' Ännu ' + left + (left === 1 ? ' medalj' : ' medaljer') + '<span class="sr">. Låst. Du behöver ' + left + (left === 1 ? ' medalj' : ' medaljer') + ' till.</span></em>') + '</span></button>';
      });
      html += '</div></section>';
      setView(html);
      progress.seenU = openIds(); try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch (e) { }
      app.querySelectorAll('.pick:not(.locked)').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-id');
          if (b.getAttribute('data-kind') === 'theme') progress.theme = id === 'auto' ? 'auto' : id; else progress.char = id;
          progress.prefTs = Date.now();
          saveProgress();
          applyTheme(null);
          var keepY = window.scrollY;
          viewHangar();
          setTimeout(function () { window.scrollTo(0, keepY); }, 60);
          setTimeout(function () {
            var say = document.getElementById('hangsay'); if (say) say.textContent = 'Vald: ' + (id === 'auto' ? 'automatiska världar' : (byId(THEMES, id) || byId(CHARS, id) || {}).name);
            var again = app.querySelector('.pick[data-kind="' + b.getAttribute('data-kind') + '"][data-id="' + id + '"]'); if (again) { try { again.focus({ preventScroll: true }); } catch (e) { } }
          }, 120);
        });
      });
    }).catch(showError);
  }
  function viewDefault() {
    focusMode(false);
    loadAll().then(function (all) {
      var act = sortActive(all.list), pick = act[0] || all.list[0];
      var sid = pick ? pick.a.subject : (all.m.subjects[0] || {}).id;
      if (sid) { location.replace('#/s/' + sid); return; }
      setView('<div class="card empty"><p><b>Inga uppdrag än.</b></p></div>');
    }).catch(showError);
  }
  function viewSubject(sid, focus) {
    focusMode(false);
    loadAll().then(function (all) {
      var mine = all.list.filter(function (x) { return x.a.subject === sid; });
      var act = sortActive(mine);
      var pick = act[0] || yearOrder(mine)[mine.length - 1];
      if (pick) return renderSubjectMap(all, sid, null);
      var subj = all.m.subjects.filter(function (s) { return s.id === sid; })[0];
      if (!subj) { location.replace('#/'); return; }
      applyTheme(subj.id); renderSide(all, subj.id);
      setView(banner(subj, [], null) + '<div class="card empty"><div class="big">' + vehicleFor(sid, 120) + '</div><p><b>Inga uppdrag här än.</b></p><p class="muted">Nya uppdrag dyker upp när skolan ger läxor eller prov i ' + esc(subj.name) + '.</p></div>');
    }).catch(showError);
  }
  function viewAssignment(aid) {
    focusMode(false);
    loadAll().then(function (all) {
      var x = all.list.filter(function (y) { return y.a.id === aid; })[0];
      if (!x) throw new Error('Hittar inte uppdraget');
      renderSubjectMap(all, x.a.subject, aid);
    }).catch(showError);
  }
  function banner(subj) {
    return storageBanner() + '<section class="banner"><div class="brow"><h1>' + subjIco(subj.id, 26) + ' ' + esc(subj.name) + '</h1><div class="bcadet">' + cadetSVG(rankIdx(progress.xp || 0), medalCount(), 54) + xpBar() + '</div></div>' + (SHOW_HANGAR ? '<a class="hangbtn" href="#/hangar">' + ico('hangar', 18) + ' Hangaren</a> ' : '') + '<a class="hangbtn" href="#/year/all">' + ico('cal', 18) + ' ' + esc(yearName()) + '</a></section>';
  }
  // ---------- "Nytt!": an assignment that is still open and that Lev has not opened yet ----------
  function isNewA(x) {
    if (isPast(x.a) || isDone(x)) return false;
    if ((Array.isArray(progress.seenA) ? progress.seenA : []).indexOf(x.a.id) >= 0) return false;
    var pre = x.a.id + '/';
    return !Object.keys(progress.items || {}).some(function (k) { return k.indexOf(pre) === 0; });
  }
  function markSeenA(id) {
    progress.seenA = Array.isArray(progress.seenA) ? progress.seenA : [];
    if (progress.seenA.indexOf(id) < 0) { progress.seenA.push(id); saveProgress(); }
  }
  function dueText(a) {
    if (!a.due) return a.week || '';
    var wk = a.week && /vecka/i.test(a.week) ? a.week + ' · ' : '';
    var n = daysLeft(a), when = n == null || n < 0 ? '' : n === 0 ? ' · i dag!' : n === 1 ? ' · i morgon' : ' · om ' + n + ' dagar';
    return wk + (a.dueLabel || 'Läxa') + ' ' + a.due + when;
  }
  // the subject: one round stop per week, in date order. Finished months fold into one stop, the current month is open. Årsprov is the last stop (locked).
  function examOpen() { return false; }
  var MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
  var openMonths = {};
  // [how far across, label on the right-hand side?]: nodes wander over the whole width; two in a row on one side always differ enough to make a curve, never a straight line
  var WSEQ = [[0.0, 0], [0.9, 1], [0.15, 1], [0.75, 0], [0.1, 0], [0.55, 1], [0.8, 0], [0.0, 1], [1, 1], [0.35, 0], [0.9, 0], [0.05, 1]];
  // map label: the subject already says what it is, so "Glosor: på restaurangen" becomes "På restaurangen"
  function mapTitle(t) { t = String(t || '').replace(/^glosor:\s*/i, ''); return t.charAt(0).toUpperCase() + t.slice(1); }
  // progress of a week, 0..1: a finished week shows all three stars, otherwise the stars earned so far (missions: parts done)
  function weekProgress(x, st, t) { if (x.won) return 1; return t.max ? Math.min(1, t.got / t.max) : (st.length ? t.done / st.length : 0); }
  // three stars, filled by fraction (1.5 of 3 = one and a half stars)
  function mapStars(r) { var h = ''; for (var i = 0; i < 3; i++) h += '<i style="--p:' + Math.max(0, Math.min(1, r * 3 - i)).toFixed(2) + '">★</i>'; return h; }
  // where a week's circle leads: straight into the training of its current part (all parts done: the mixed test again)
  function trainHref(x, st) {
    var ci = currentIdx(x.a.id, st, false), s = st[Math.min(ci, st.length - 1)];
    return s ? actions(x.d, s).main[1] : '#/a/' + x.a.id;
  }
  // ONE map per subject: every assignment is its own section of the route (a sign with its name), followed by its parts
  // (Del 1, Del 2 … Slutuppdrag) and its goal. Nothing is nested: the parts sit right on the subject map.
  // Finished assignments shrink to their sign + goal (tap the sign to show the parts again); the oldest finished ones fold into "Klara veckor".
  var ISLE_START = '<svg class="isle" width="84" height="64" viewBox="0 0 84 64" aria-hidden="true"><ellipse cx="42" cy="56" rx="38" ry="6" fill="#0a3f66" opacity=".25"/><path d="M6 54 Q14 38 42 38 Q70 38 78 54 Q42 62 6 54Z" fill="#F2D38B"/><path d="M14 50 Q42 56 70 50 Q64 44 42 44 Q20 44 14 50Z" fill="#E6BE6B"/><path d="M44 42 Q48 28 42 10" stroke="#8A5A2B" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M42 11 Q28 4 16 14 Q30 9 42 11Z" fill="#2E9E5B"/><path d="M42 11 Q56 2 70 12 Q54 8 42 11Z" fill="#2E9E5B"/><path d="M42 11 Q30 14 24 26 Q34 16 42 11Z" fill="#228B4E"/><path d="M42 11 Q54 14 60 26 Q50 16 42 11Z" fill="#228B4E"/><circle cx="41" cy="14" r="2.4" fill="#6B4423"/><circle cx="45" cy="15" r="2.2" fill="#6B4423"/></svg>';
  var ISLE_END = '<svg class="isle" width="84" height="56" viewBox="0 0 84 56" aria-hidden="true"><ellipse cx="42" cy="50" rx="34" ry="5" fill="#0a3f66" opacity=".25"/><path d="M12 48 Q18 36 42 36 Q66 36 72 48 Q42 55 12 48Z" fill="#F2D38B"/><path d="M42 38 V8" stroke="#6B4423" stroke-width="3" stroke-linecap="round"/><path d="M43 9 L66 16 L43 24Z" fill="#E85D04"/><path d="M26 44 Q32 40 38 44" stroke="#C9A24E" stroke-width="2" fill="none"/></svg>';
  var openA = {};
  function renderSubjectMap(all, sid, focusAid, keepY) {
    var subj = all.m.subjects.filter(function (s) { return s.id === sid; })[0] || { id: sid, name: '' };
    applyTheme(sid); renderSide(all, sid);
    var TT = THEME_TXT[themeOf(sid)];
    var mine = yearOrder(all.list.filter(function (y) { return y.a.subject === sid; })), act = sortActive(mine);
    var cur = focusAid || (act[0] ? act[0].a.id : null);
    mine.forEach(function (x) { x.st = stationsFor(x.d); x.won = allWon(x.st); if (x.won && !isPreDone(x.a.id)) awardMedal(x.a.id); });
    if (focusAid) markSeenA(focusAid);
    var lead = 0; while (lead < mine.length && mine[lead].won && mine[lead].a.id !== cur) lead++;
    var nfold = lead - 2 >= 3 ? lead - 2 : 0, foldOpen = !!openMonths[sid];
    var k = 0, ci = -1, html = banner(subj) + '<section class="route smap" aria-label="' + esc(subj.name) + ': karta"><svg class="path" aria-hidden="true"></svg><div class="ship" aria-hidden="true">' + marker(sid) + '</div><ol class="stns">';
    function sw() { return SWAY[k++ % SWAY.length]; }
    if (nfold) {
      html += '<li class="stn goal won month" style="--f:' + sw() + '"><button class="node monthnode" type="button" data-m="1" aria-expanded="' + foldOpen + '" aria-label="Klara veckor: ' + nfold + '. ' + (foldOpen ? 'Dölj' : 'Visa') + '">' + ico('check', 26) + '</button>' +
        '<div class="scard"><span class="sk">Klara veckor</span><b class="stt">' + nfold + ' uppdrag klara</b><span class="sl note">' + (foldOpen ? 'dölj ▴' : 'visa ▾') + '</span></div></li>';
    }
    mine.forEach(function (x, xi) {
      if (xi < nfold && !foldOpen) return;
      var a = x.a, d = x.d, st = x.st, isCur = a.id === cur, done = st.filter(function (q) { return q.status === 'won'; }).length;
      var expanded = !x.won || isCur || openA[a.id];
      html += '<li class="sechead' + (isCur ? ' cur' : '') + (x.won ? ' won' : '') + '" id="sec-' + esc(a.id) + '">' + ISLE_START +
        '<div class="sign"><p class="sgt">' + tile(a, d, 20) + ' <b>' + esc(a.title) + '</b>' + (isNewA(x) ? ' <span class="newpill">Nytt!</span>' : '') + '</p>' +
        '<p class="row sgm">' + dueChip(a) + '<span class="note">' + (x.won ? '🏅 ' : '') + done + ' av ' + st.length + ' klara</span>' +
        (x.won && !isCur ? '<button type="button" class="linkbtn" data-x="' + esc(a.id) + '" aria-expanded="' + !!expanded + '">' + (expanded ? 'dölj delar ▴' : 'visa delar ▾') + '</button>' : '') + '</p>' +
        (expanded && d.intro ? '<details class="intro"><summary>' + ico('speech', 18) + ' Vad handlar uppdraget om?</summary><div class="row between" style="flex-wrap:nowrap;align-items:flex-start"><p class="lead" style="margin:0;flex:1">' + fmt(d.intro) + '</p>' + speakBtn(d.intro) + '</div></details>' : '') +
        '</div></li>';
      var ai = isCur ? currentIdx(a.id, st, true) : -1;
      if (expanded) st.forEach(function (q, i) {
        var here = isCur && i === ai, ac = actions(d, q);
        if (here) ci = k;
        var node = here && q.status !== 'won' ? ico('play', 30) : q.status === 'won' ? ico('check', 26) : q.status === 'lost' ? ico('repeat', 24) : q.status === 'learning' ? ico('book', 22) : q.kind === 'mixed' ? ico('trophy', 24) : q.n;
        var label = q.kind === 'mixed' ? (d.kind === 'missions' ? 'Slutuppdrag' : 'Alla delar') : 'Del ' + q.n;
        html += '<li class="stn ' + q.status + (here ? ' cur' : '') + '" style="--f:' + sw() + '">' +
          '<a class="node" href="' + ac.main[1] + '" data-go="' + q.id + '" data-aid="' + esc(a.id) + '" aria-label="' + esc(a.title + ', ' + label + ': ' + q.title + ' – ' + ac.main[0]) + '"' + (here ? ' aria-current="step"' : '') + '>' + node + '</a>' +
          '<div class="scard' + (here ? ' open' : '') + '"><span class="sk">' + label + '</span><b class="stt">' + esc(q.title) + '</b><span class="sl">' + statusLine(d, q) + '</span>' +
          (here ? '<span class="tap">' + ico('play', 14) + ' ' + esc(ac.main[0]) + '</span>' : '') +
          (here && ac.more.length ? '<p class="morelinks">' + ac.more.map(function (m) { return '<a href="' + m[1] + '">' + esc(m[0]) + '</a>'; }).join('') + '</p>' : '') + '</div></li>';
      });
      if (isCur && ai >= st.length) ci = k;
      html += '<li class="stn goal' + (x.won ? ' won' : '') + '" style="--f:' + sw() + '"><span class="node chestnode" aria-hidden="true">' + goalSVG(sid, x.won) + '</span><div class="scard"><span class="sk">Mål</span><b class="stt">' + (x.won ? TT.won : 'Klara alla delar') + '</b></div></li>' +
        '<li class="secend" aria-hidden="true">' + ISLE_END + '</li>';
    });
    if (ci < 0) ci = k;
    html += '<li class="stn goal ahead2" style="--f:' + sw() + '"><button class="node" type="button" data-tip="Här dyker nästa uppdrag upp när skolan ger nya läxor." aria-label="Nya läxor kommer: tryck för mer">…</button><div class="scard"><span class="sk">Snart</span><b class="stt">Nya läxor kommer</b><span class="wktip note" role="status"></span></div></li>';
    html += '<li class="stn goal examstop locked" style="--f:' + sw() + '"><button class="node" type="button" data-tip="Årsprovet öppnas i ' + esc(yearEnds()) + '. Då samlas allt du har övat på." aria-label="Årsprov: låst, tryck för mer">' + ico('lock', 26) + '</button><div class="scard"><span class="sk">Årsprov</span><b class="stt">Låst</b><span class="wktip note" role="status"></span></div></li>';
    html += '</ol><span class="seabed" aria-hidden="true"></span></section>';
    setView(html);
    drawRoute('s:' + sid, ci, ci);
    app.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        var aid = b.getAttribute('data-aid'), qid = b.getAttribute('data-go'); markSeenA(aid); selected[aid] = qid;
        var x = mine.filter(function (y) { return y.a.id === aid; })[0];
        if (x) x.st.forEach(function (q) { if (q.id === qid && q.status !== 'won') { progress.pos = progress.pos || {}; progress.pos[aid] = qid; saveProgress(); } });
      });
    });
    app.querySelectorAll('[data-tip]').forEach(function (b) {
      b.addEventListener('click', function () { var t = b.parentNode.querySelector('.wktip'); t.textContent = t.textContent ? '' : b.getAttribute('data-tip'); });
    });
    app.querySelectorAll('[data-m]').forEach(function (b) { b.addEventListener('click', function () { openMonths[sid] = !openMonths[sid]; renderSubjectMap(all, sid, focusAid, window.scrollY); }); });
    app.querySelectorAll('[data-x]').forEach(function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-x'); openA[id] = !openA[id]; renderSubjectMap(all, sid, focusAid, window.scrollY); }); });
    try {
      if (keepY != null) { window.scrollTo(0, keepY); return; }
      // coming back from a task: land on the stop you just worked on (not on the far-away "current" stop of another assignment)
      var last = null; try { last = JSON.parse(sessionStorage.getItem('ovb-lasta') || 'null'); } catch (e) { }
      var back = null;
      if (!focusAid && last && last.a) {
        back = (last.t && app.querySelector('.route a.node[data-aid="' + CSS.escape(last.a) + '"][data-go$="' + CSS.escape(last.t === 'mixed' ? 'mixed' : last.t) + '"]')) || app.querySelector('#sec-' + CSS.escape(last.a));
      }
      var c = back || (focusAid && app.querySelector('#sec-' + CSS.escape(focusAid))) || app.querySelector('.route .stn.cur') || app.querySelector('.route .stn.ahead2');
      var r = c.getBoundingClientRect(); window.scrollTo(0, r.top + window.scrollY - (focusAid && !back ? headerH() : window.innerHeight * 0.35));
    } catch (e) { }
  }
  function headerH() { var t = document.querySelector('.top'); return (t ? t.offsetHeight : 0) + 12; }
  // railway track for the train route: sleepers (short dashes across the line) + two steel rails (a mask cuts the middle out of a wide stroke)
  function trackSVG(done, rest, W, H) {
    function one(d, id, faded) {
      var m = '<mask id="' + id + '" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="#000"/>' +
        '<path d="' + d + '" fill="none" stroke="#fff" stroke-width="14" stroke-linecap="butt" stroke-linejoin="round"/><path d="' + d + '" fill="none" stroke="#000" stroke-width="9" stroke-linecap="butt" stroke-linejoin="round"/></mask>';
      var sl = '<path d="' + d + '" fill="none" stroke="' + (faded ? '#9A86B8' : '#A8734A') + '" stroke-opacity="' + (faded ? '.62' : '1') + '" stroke-width="24" stroke-dasharray="5 10" stroke-linecap="butt"/>';
      var rl = '<path d="' + d + '" fill="none" stroke="' + (faded ? '#C7BEDD' : '#F1F3F9') + '" stroke-opacity="' + (faded ? '.78' : '1') + '" stroke-width="14" stroke-linejoin="round" mask="url(#' + id + ')"/>';
      return { defs: m, body: sl + rl };
    }
    var a = rest ? one(rest, 'trRest', true) : { defs: '', body: '' }, b = one(done, 'trDone', false);
    return '<defs>' + a.defs + b.defs + '</defs>' + a.body + b.body;
  }
  var SWAY = [0.12, 0.6, 0.95, 0.45, 0.05, 0.7, 0.3, 0.85]; // how far each station sits from the left: one gently swaying dive line
  var lastShip = {};
  function drawRoute(aid, ci, base) {
    var route = app.querySelector('.route'); if (!route) return;
    var svg = route.querySelector('.path'), ship = route.querySelector('.ship');
    if (lastShip[aid] == null && progress.ship && progress.ship[aid] != null) lastShip[aid] = progress.ship[aid];
    function centers() {
      var rb = route.getBoundingClientRect();
      return Array.prototype.map.call(route.querySelectorAll('.stn .node'), function (n) { var b = n.getBoundingClientRect(); return [b.left - rb.left + b.width / 2, b.top - rb.top + b.height / 2]; });
    }
    function seg(p, a, b) { var my = (p[a][1] + p[b][1]) / 2; return ' C ' + p[a][0] + ' ' + my + ', ' + p[b][0] + ' ' + my + ', ' + p[b][0] + ' ' + p[b][1]; }
    function draw(animate) {
      var p = centers(); if (!p.length) return;
      var W = route.clientWidth, H = route.scrollHeight;
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('width', W); svg.setAttribute('height', H);
      var done = 'M ' + p[0][0] + ' ' + p[0][1], rest = '';
      for (var i = 1; i < p.length; i++) { if (i <= ci) done += seg(p, i - 1, i); else rest += (rest ? '' : 'M ' + p[i - 1][0] + ' ' + p[i - 1][1]) + seg(p, i - 1, i); }
      if (document.body.getAttribute('data-theme') === 'rail') svg.innerHTML = trackSVG(done, rest, W, H);
      else svg.innerHTML = (rest ? '<path d="' + rest + '" class="todo"/>' : '') + '<path d="' + done + '" class="did"/>';
      var to = p[Math.min(ci, p.length - 1)], from = lastShip[aid] != null ? p[Math.min(lastShip[aid], p.length - 1)] : to;
      var put = function (q) {
        if (route.classList.contains('weeks')) { // weeks map: the vehicle sits beside the circle (on the side with room), never over a name
          var W = route.clientWidth, right = q[0] < W / 2;
          ship.style.left = Math.max(2, Math.min(W - 98, right ? q[0] + 42 : q[0] - 140)) + 'px'; ship.style.top = (q[1] - 34) + 'px'; return;
        }
        ship.style.left = Math.max(2, Math.min(route.clientWidth - 98, q[0] - 48)) + 'px'; ship.style.top = (q[1] - 92) + 'px';
      };
      if (animate && from !== to) { ship.classList.add('still'); put(from); void ship.offsetWidth; ship.classList.remove('still'); }
      else ship.classList.add('still');
      put(to); if (!animate) setTimeout(function () { ship.classList.remove('still'); }, 50);
    }
    draw(true);
    lastShip[aid] = ci;
    progress.ship = progress.ship || {}; if (progress.ship[aid] !== base) { progress.ship[aid] = base; try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch (e) { } }
    if (window.__ovbResize) window.removeEventListener('resize', window.__ovbResize);
    window.__ovbResize = function () { if (document.body.contains(route)) draw(false); };
    window.addEventListener('resize', window.__ovbResize);
  }

  function viewLearn(aid, tid, idx) {
    loadAssignment(aid).then(function (a) {
      var t = a.topics.filter(function (x) { return x.id === tid; })[0];
      if (!t) throw new Error('Hittar inte delen');
      focusMode(true); setPos(aid, tid);
      idx = Math.max(0, Math.min(idx, t.learn.length - 1));
      var c = t.learn[idx], last = idx === t.learn.length - 1;
      var dots = '<div class="dots" aria-label="Kort ' + (idx + 1) + ' av ' + t.learn.length + '">' + t.learn.map(function (_, i) { return '<i class="' + (i <= idx ? 'on' : '') + '"></i>'; }).join('') + '</div>';
      var html = '<a class="crumb" href="#/s/' + esc(a.subject) + '">← Till kartan</a>' +
        '<p class="note" style="margin:0">📘 ' + esc(t.title) + ' · kort ' + (idx + 1) + ' av ' + t.learn.length + '</p>' + dots +
        '<div class="card pop"><div class="row between" style="flex-wrap:nowrap"><h2 style="margin:0;flex:1">' + fmt(c.title) + '</h2>' + speakBtn(c.title + '. ' + c.text + (c.visual && c.visual.caption ? '. ' + c.visual.caption : '')) + '</div>' +
        '<p class="lead">' + fmt(c.text) + '</p>' + visual(c.visual) +
        (c.example ? '<div class="ex"><div class="row between" style="flex-wrap:nowrap"><span lang="en" class="exen">' + fmt(c.example.en) + '</span>' + speakBtn(c.example.en.replace(/\*\*/g, ''), 'en') + '</div><div class="note">' + fmt(c.example.sv) + '</div></div>' : '') +
        (c.try ? '<div class="try"><h4>' + (c.try.demo ? 'Titta så här! 👀' : 'Prova själv!') + '</h4><div class="trybox"></div></div>' : '') + '</div>' +
        '<div class="row between">' +
        (idx > 0 ? '<a class="btn secondary" href="#/a/' + a.id + '/t/' + t.id + '/learn/' + (idx - 1) + '">← Bakåt</a>' : '<span></span>') +
        (last ? '<a class="btn next" href="#/a/' + a.id + '/t/' + t.id + (readSession(a.id, t.id, true) ? '/retry' : '/test') + '">' + (a.kind === 'missions' ? 'Klar! Till uppdragen →' : 'Klar! Till testet →') + '</a>' : '<a class="btn" href="#/a/' + a.id + '/t/' + t.id + '/learn/' + (idx + 1) + '">Nästa →</a>') +
        '</div>';
      setView(html);
      if (c.try) {
        var tb = app.querySelector('.trybox');
        var runTry = function () {
          renderQuestion(c.try, tb, function (ok, fbw, ms, second) {
            if (ok || second) return;
            var r = document.createElement('div'); r.className = 'row end';
            r.innerHTML = '<button class="btn secondary small again" type="button">' + (c.try.demo ? 'Titta igen' : 'Försök igen') + '</button>';
            fbw.parentNode.appendChild(r);
            r.querySelector('button').addEventListener('click', runTry);
          }, { autofocus: false, learn: true });
        };
        runTry();
      }
      if (last) { var r = rec(a.id + '/' + t.id); if (!r.learned) { r.learned = true; saveProgress(); } }
    }).catch(showError);
  }

  // quiz session survives reloads (iPad Safari reloads background tabs)
  var SKEY = 'ovb-session-v1';
  function sigOf(all) { var s = JSON.stringify(all), h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h; }
  function saveSession() {
    try { localStorage.setItem(SKEY, JSON.stringify({ t: Date.now(), sig: sigOf(session.all), aid: session.a.id, tid: session.tid, idxs: session.idxs, pos: session.pos, right: session.right, second: session.second, missed: session.missed, retry: session.retry, twinRun: session.twinRun, att: session.att || null, given: session.given || {} })); } catch (e) { }
  }
  function clearSession() { try { localStorage.removeItem(SKEY); sessionStorage.removeItem(SKEY); sessionStorage.removeItem(EKEY); } catch (e) { } }
  function readSession(aid, tid, wantRetry) {
    try { var s = JSON.parse(localStorage.getItem(SKEY)); if (s && s.aid === aid && s.tid === tid && !!s.retry === !!wantRetry && s.pos <= s.idxs.length) return s; } catch (e) { }
    return null;
  }

  function startQuiz(aid, tid, onlyIdx) {
    return loadAssignment(aid).then(function (a) {
      var t = tid === 'mixed' ? null : a.topics.filter(function (x) { return x.id === tid; })[0];
      var all = tid === 'mixed' ? a.mixed : (t && t.test);
      if (!all) throw new Error('Hittar inte testet');
      focusMode(true); setPos(aid, tid);
      if (onlyIdx === 'missed') { var mm = (peek(aid + '/' + tid).missed || []).filter(function (i) { return i < all.length; }); onlyIdx = mm.length ? mm : null; }
      var saved = readSession(aid, tid, !!onlyIdx);
      var idxs = onlyIdx || all.map(function (_, i) { return i; });
      if (!onlyIdx && !saved && a.kind !== 'missions' && rec(a.id + '/' + tid).best != null && idxs.length > 3) idxs = idxs.slice(0, 2).concat(shuffle(idxs.slice(2)));
      // every new session uses the other variant (original or twin) than the one shown last time
      var twinRun = a.kind !== 'missions' && peek(a.id + '/' + tid).shown === 0;
      session = { t: t, a: a, tid: tid, title: tid === 'mixed' ? (a.mixedTitle || 'Blandat test') : t.title, all: all, idxs: idxs, pos: 0, right: 0, second: 0, missed: [], retry: !!onlyIdx, twinRun: twinRun };
      if (saved && saved.sig !== sigOf(all)) { saved = null; clearSession(); } // the test was changed since: an old saved position could point at the wrong questions
      if (saved && saved.idxs.every(function (i) { return i < all.length; })) { session.idxs = saved.idxs; session.pos = saved.pos; session.right = saved.right; session.missed = saved.missed; session.retry = saved.retry; session.second = saved.second || 0; session.twinRun = !!saved.twinRun; session.att = saved.att || null; session.given = saved.given || {}; }
      else if (a.kind !== 'missions') { rec(a.id + '/' + tid).shown = twinRun ? 1 : 0; saveProgress(); } // a restart (Avbryt) gets the other variant
      renderQuizStep();
    }).catch(showError);
  }

  function renderQuizStep() {
    var s = session, n = s.idxs.length;
    if (s.pos >= n) return renderQuizEnd();
    saveSession();
    var base = s.all[s.idxs[s.pos]], useTwin = !!base.twin && !!s.twinRun, q = useTwin ? base.twin : base;
    if (s.a.exam) answerLang = base._lang || null;
    var html = '<div class="row between"><a class="crumb cancel" href="' + (s.a.exam ? '#/year/' + s.a.id.slice(5) : '#/a/' + s.a.id) + '">← Avbryt</a><span class="note">' + (s.retry ? 'Öva igen · ' : '') + esc(s.title) + '</span></div>' +
      '<div class="progress" aria-hidden="true"><i style="width:' + Math.round(100 * s.pos / n) + '%"></i></div>' +
      '<p class="note" style="margin:0 0 4px">' + (s.a.kind === 'missions' ? 'Uppdrag ' : 'Fråga ') + (s.pos + 1) + ' av ' + n + (s.pos > 0 && !s.retry ? ' · <button type="button" class="linkbtn restartq">Börja om från början</button>' : '') + '</p>' +
      '<div class="card qbox pop"></div>';
    setView(html);
    var rq = app.querySelector('.restartq');
    if (rq) rq.addEventListener('click', function () {
      if (!rq.getAttribute('data-sure')) { rq.setAttribute('data-sure', '1'); rq.textContent = 'Säker? Tryck igen för att börja om'; return; }
      var aid = s.a.id, tid = s.tid; clearSession(); startQuiz(aid, tid);
    });
    app.querySelector('.qbox').setAttribute('data-idx', s.idxs[s.pos]);
    if (useTwin) app.querySelector('.qbox').setAttribute('data-twin', '1');
    var testMode = !s.retry && s.a.kind !== 'missions';
    if (testMode) app.querySelector('.qbox').insertAdjacentHTML('beforebegin', '<p class="note testnote">🔒 Ett försök per fråga. Rätt och fel ser du i slutet.</p>');
    var resume = s.att && s.att.pos === s.pos ? s.att : null;
    var bkey = s.a.id + '/' + s.tid, curIdx = s.idxs[s.pos], burnedQ = (peek(bkey).burned || []).indexOf(curIdx) >= 0;
    renderQuestion(q, app.querySelector('.qbox'), function (ok, fbw, ms, second, given, extra) {
      if (!ok && given != null) { s.given = s.given || {}; s.given[s.idxs[s.pos]] = given; }
      if (burnedQ) { var br = rec(bkey); br.burned = (br.burned || []).filter(function (i) { return i !== curIdx; }); saveProgress(); }
      if (ok) s.right++; else s.missed.push(s.idxs[s.pos]);
      if (second) s.second = (s.second || 0) + 1;
      s.att = null;
      if (ms) { var tr = rec(s.a.id + '/' + s.tid + '#' + s.idxs[s.pos]); tr.times = (tr.times || []).concat([Math.round(ms / 1000)]).slice(-20); tr.self = (tr.self || []).concat([ok ? 1 : 0]).slice(-20); if (extra) { tr.peeks = (tr.peeks || []).concat([extra.peeks]).slice(-20); tr.ckwrong = (tr.ckwrong || []).concat([extra.ckWrong]).slice(-20); tr.markwrong = (tr.markwrong || []).concat([extra.markWrong]).slice(-20); } saveProgress(); }
      s.pos++; saveSession(); // answer is locked in even if the page reloads now
      var b = document.createElement('div'); b.className = 'row end';
      b.innerHTML = '<button class="btn nextq" type="button">' + (s.pos < n ? (s.a.kind === 'missions' ? 'Nästa uppdrag →' : 'Nästa fråga →') : 'Se resultatet →') + '</button>';
      fbw.parentNode.appendChild(b);
      var nb = b.querySelector('button'), used = false;
      nb.addEventListener('click', function () { if (used) return; used = true; renderQuizStep(); });
      try { nb.focus({ preventScroll: true }); } catch (e) { }
      try { b.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { }
    }, { exam: testMode, resume: testMode ? null : resume, burned: testMode ? false : burnedQ, cardLink: s.a.exam ? (base._src ? '#/a/' + base._src.aid + '/t/' + base._src.tid + '/learn/0' : '#/year/' + s.a.id.slice(5)) : s.tid === 'mixed' ? '#/a/' + s.a.id : '#/a/' + s.a.id + '/t/' + s.tid + '/learn/0', onMiss: function (st) { st.pos = s.pos; s.att = st; saveSession(); } });
  }

  // after a test: the questions that went wrong, with Lev's own answer – never the right one
  function reviewHTML(s) {
    if (s.retry || s.a.kind === 'missions' || !s.missed.length) return '';
    return '<section class="card review" aria-labelledby="rvh"><h2 id="rvh" style="margin-top:0">Det här blev fel (' + s.missed.length + ')</h2><p class="note">Rätt svar visas inte. Öva på frågorna, så hittar du det själv!</p><ol class="revlist">' +
      s.missed.map(function (i) {
        var base = s.all[i]; if (!base) return '';
        var q = s.twinRun && base.twin ? base.twin : base, g = s.given && s.given[i];
        if (s.a.exam) answerLang = base._lang || null;
        return '<li><div class="rq">' + fmt(q.q) + '</div>' + (q.visual ? visual(q.visual) : '') + (g != null && g !== '' ? '<p class="ry">✗ Ditt svar: ' + fmt(String(g)) + '</p>' : '') + '</li>';
      }).join('') + '</ol></section>';
  }
  function renderQuizEnd() {
    var s = session, n = s.idxs.length, key = s.a.id + '/' + s.tid, r = rec(key);
    clearSession();
    try { history.replaceState(null, '', s.a.exam ? '#/year/' + s.a.id.slice(5) : '#/a/' + s.a.id); } catch (e) { }
    var isM = s.a.kind === 'missions';
    // points: full only for a first run or a new best; retakes and practice give a little, so memorising doesn't pay
    var prevBest = r.best, sec = s.second || 0, today = (function (d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); })(new Date()), openBefore = openIds();
    // the "extra" points for repeating something already done are paid once per day and test, so easy retakes can't be farmed for rank
    var mDone = isM && r.mdone, core = isM ? (s.retry || mDone ? 0 : n * 10) : s.retry ? 0 : (prevBest == null ? s.right * 10 + sec * 2 : Math.max(0, s.right - prevBest) * 10);
    if (s.a.exam) { core = prevBest == null ? s.right * 3 : Math.max(0, s.right - prevBest) * 3; } // the exam repeats things already practised: a few points for a new best, no farming
    var extra = s.a.exam ? 0 : isM ? (s.retry || mDone ? n * 5 : 0) : s.retry ? s.right * 3 + sec : (prevBest == null ? 0 : s.right * 2 + sec * 2);
    // extra points: once per test and day, and at most 60 m of them per day in total
    var xd = progress.extraToday && progress.extraToday.d === today ? progress.extraToday : { d: today, n: 0 };
    var allowed = r.extraDay === today ? 0 : Math.max(0, Math.min(extra, 60 - xd.n));
    var capped = extra > 0 && allowed < extra;
    if (allowed > 0) { r.extraDay = today; xd.n += allowed; }
    progress.extraToday = xd;
    var gained = core + allowed;
    if (isM) r.mdone = true;
    addXP(gained);
    var before = rankOf(progress.xp - gained)[1], after = rankOf(progress.xp)[1];
    var stars = null, ratio = s.right / n;
    if (!s.retry && s.a.noExam && !r.first) r.first = { right: s.right, n: n, date: new Date().toISOString(), missed: s.missed.slice() };
    if (!s.retry) { r.best = Math.max(r.best || 0, s.right); r.last = s.right; stars = starsFor(s.right, n); r.missed = s.missed.slice(); if (s.right / n >= 0.7) r.practiced = false; }
    else { r.missed = s.missed.slice(); if (!s.missed.length) r.practiced = true; }
    delete selected[s.a.id];
    r.updated = new Date().toISOString();
    var weakList = [];
    if (s.a.exam) {
      r.missed = []; r.burned = []; // a new draw every time, so question numbers mean nothing next time
      var wk = {}; s.missed.forEach(function (i) { var sr = s.all[i] && s.all[i]._src; if (sr) { var k = sr.aid + '|' + sr.tid; wk[k] = wk[k] || { id: sr.aid, tid: sr.tid, n: sr.tt + ' (' + sr.at + ')', c: 0 }; wk[k].c++; } });
      weakList = Object.keys(wk).map(function (k) { return wk[k]; }).sort(function (p, q) { return q.c - p.c; }).slice(0, 4).map(function (w) { return { id: w.id, tid: w.tid, n: w.n }; });
      var sidE = s.a.id.slice(5); progress.exams = progress.exams && typeof progress.exams === 'object' ? progress.exams : {};
      progress.exams[sidE] = (Array.isArray(progress.exams[sidE]) ? progress.exams[sidE] : []).concat([{ t: r.updated, r: s.right, n: n, w: weakList }]).slice(-40);
    }
    saveProgress();
    var newMedal = allWon(stationsFor(s.a)) && awardMedal(s.a.id);
    var unlocked = openIds().filter(function (i) { return openBefore.indexOf(i) < 0; });
    var big = s.right === n ? '🏆' : ratio >= 0.7 ? '🚀' : '💪';
    var msg = s.right === n ? 'Fullpott! Alla rätt!' : ratio >= 0.7 ? 'Riktigt bra jobbat!' : 'Bra kämpat! Varje försök gör hjärnan starkare.';
    var nextTip = '';
    if (!s.retry && ratio >= 0.7) nextTip = s.tid === 'mixed' ? '🎖️ Blandat test klart! Ta en välförtjänt paus.' : '🎖️ Bra jobbat! Ta en paus när du vill.';
    if (!s.retry && ratio < 0.5 && s.t && !s.a.noExam) nextTip = '📘 Tips: titta på Lär dig en gång till och gör sedan testet igen.';
    var m = s.missed.length;
    var retryLabel = s.retry ? (m === 1 ? 'Öva igen på frågan' : 'Öva igen på ' + m + ' frågor') : (m === 1 ? 'Öva på misstaget' : 'Öva på de ' + m + ' misstagen');
    var learnBtn = (m && s.t) ? '<a class="btn secondary wide" href="#/a/' + s.a.id + '/t/' + s.t.id + '/learn/0">📘 Repetera Lär dig</a>' : '';
    var retryBtn = m ? '<button class="btn wide retry" type="button">' + retryLabel + '</button>' : '';
    var html = '<div class="card result pop"><div class="big">' + big + '</div><p class="score">' + s.right + ' av ' + n + ' rätt</p>' + (s.second ? '<p class="note">+ ' + s.second + ' rätt efter fler försök</p>' : '') +
      (stars != null && !s.a.noExam ? '<p>' + starHTML(stars) + '</p>' : '') + '<p class="lead">' + msg + '</p>' +
      '<p><span class="badge">' + (gained ? '+' + gained + ' m' : 'Bra övat!') + '</span></p>' +
      (capped ? '<p class="note">Du har redan fått extrapoäng för det här testet i dag (eller nått dagens max på 60 m). Att öva mer hjälper ändå – och i morgon ger det poäng igen!</p>' : '') +
      (before !== after ? '<p class="lead">🎖️ Ny grad: <b>' + after + '</b>!</p>' : '') +
      (before !== after || newMedal || unlocked.length ? '<div class="levelup">' + cadetSVG(rankIdx(progress.xp), medalCount(), 96) + '</div>' : '') +
      (newMedal ? '<p class="lead">🏅 Du klarade hela uppdraget och fick en medalj!</p>' : '') +
      '</div>' +
      (nextTip ? '<p class="note" style="text-align:center">' + nextTip + '</p>' : '') +
      (s.a.noExam ? '<p class="note" style="text-align:center">📋 Resultatet är sparat. Nu börjar träningen – Pilotens checklista!</p>' : '') +
      '<div class="stack">' + (s.a.noExam ? '' : retryBtn + learnBtn) +
      '<a class="btn secondary wide" href="#/s/' + esc(s.a.subject) + '">🗺️ Till kartan</a></div>' + reviewHTML(s) +
      (SHOW_HANGAR && unlocked.length ? '<p class="note unlocknote">🔓 Nytt i <a href="#/hangar">Hangaren</a>: ' + unlocked.map(unlockName).join(' och ') + '! Titta på det när du övat klart.</p>' : '');
    if (s.a.exam) {
      var sidX = s.a.id.slice(5), pass = ratio >= EXAM_PASS, hist = examHist(sidX);
      html = '<div class="card result pop"><div class="big">' + (pass ? '🏆' : '💪') + '</div><p class="score">' + s.right + ' av ' + n + ' rätt</p><p>' + starHTML(starsFor(s.right, n)) + '</p>' +
        '<p class="lead">' + (pass ? (s.right === n ? 'Fullpott på årsprovet!' : 'Årsprovet klarat! Riktigt starkt jobbat.') : 'Bra kämpat! Det här provet har alla uppdrag hittills i ' + esc(yearName().toLowerCase()) + '. Varje försök gör dig starkare.') + '</p>' +
        '<p><span class="badge">' + (gained ? '+' + gained + ' m' : 'Bra övat!') + '</span></p>' +
        (capped ? '<p class="note">Du har redan fått extrapoäng för det här provet i dag (eller nått dagens max på 60 m). I morgon ger det poäng igen!</p>' : '') +
        (before !== after ? '<p class="lead">🎖️ Ny grad: <b>' + after + '</b>!</p>' : '') +
        (newMedal ? '<p class="lead">🏅 Du fick medaljen Årets mästare!</p><div class="levelup">' + cadetSVG(rankIdx(progress.xp), medalCount(), 96) + '</div>' : '') + '</div>' +
        (weakList.length ? '<div class="card"><h2 style="margin-top:0">Öva mer på</h2><ul class="later">' + weakList.map(function (w) { return '<li><a class="lrow" href="#/a/' + esc(w.id) + '/t/' + esc(w.tid) + '/learn/0"><span class="lt"><b>' + esc(w.n) + '</b></span><span aria-hidden="true">›</span></a></li>'; }).join('') + '</ul></div>' : '') +
        reviewHTML(s) + '<div class="stack"><a class="btn wide" href="#/a/' + esc(s.a.id) + '/mixed">Nytt försök</a><a class="btn secondary wide" href="#/year/' + esc(sidX) + '">' + (sidX === 'all' ? 'Till ' + esc(yearName()) : 'Till kartan') + '</a></div>' +
        (SHOW_HANGAR && unlocked.length ? '<p class="note unlocknote">🔓 Nytt i <a href="#/hangar">Hangaren</a>: ' + unlocked.map(unlockName).join(' och ') + '! Titta på det när du övat klart.</p>' : '');
      setView(html); return;
    }
    if (isM) {
      var mm = s.missed.length;
      html = '<div class="card result pop"><div class="big">🎖️</div><p class="score">' + n + ' uppdrag klara!</p>' +
        (newMedal ? '<p class="lead">🏅 Du klarade hela uppdraget och fick en medalj!</p>' : '') + '<p class="lead">' + (s.right === n ? 'Alla helt själv – riktigt starkt! 🏅' : s.right > 0 ? s.right + ' av dem helt själv. Bra jobbat!' : 'Du tog hjälp av en ledtråd – det är så man lär sig. Bra jobbat!') + '</p>' +
        '<p><span class="badge">' + (gained ? '+' + gained + ' m' : 'Bra övat!') + '</span></p>' +
      (capped ? '<p class="note">Du har redan fått extrapoäng för det här testet i dag (eller nått dagens max på 60 m). Att öva mer hjälper ändå – och i morgon ger det poäng igen!</p>' : '') + (before !== after ? '<p class="lead">🎖️ Ny grad: <b>' + after + '</b>!</p>' : '') +
        '</div>' +
        (!s.retry ? '<p class="note" style="text-align:center">🎖️ Bra jobbat! Ta en paus när du vill.</p>' : '') +
        '<div class="stack">' + (mm ? '<button class="btn wide retry" type="button">' + (mm === 1 ? 'Gör om uppdraget där du tog hjälp' : 'Gör om de ' + mm + ' där du tog hjälp') + '</button>' : '') +
        '<a class="btn secondary wide" href="#/s/' + esc(s.a.subject) + '">🗺️ Till kartan</a></div>' +
        (SHOW_HANGAR && unlocked.length ? '<p class="note unlocknote">🔓 Nytt i <a href="#/hangar">Hangaren</a>: ' + unlocked.map(unlockName).join(' och ') + '! Titta på det när du övat klart.</p>' : '');
    }
    setView(html);
    var rb = app.querySelector('.retry');
    if (rb) rb.addEventListener('click', function () { location.hash = '#/a/' + s.a.id + (s.tid === 'mixed' ? '/mixed/retry' : '/t/' + s.tid + '/retry'); });
  }

  function storageBanner() {
    try { localStorage.setItem('ovb-t', '1'); localStorage.removeItem('ovb-t'); return ''; }
    catch (e) { return '<div class="card note" style="padding:10px 14px">⚠️ Framsteg sparas inte i privat läge.</div>'; }
  }

  function showError(e) {
    setView('<div class="card empty"><div class="big">🧭</div><p><b>Hoppsan, något gick fel.</b></p><p class="muted">' + esc(e && e.message || '') + '</p><a class="btn" href="#/">Till start</a></div>');
  }

  // ---------- router ----------
  function route() {
    var h = location.hash.replace(/^#\/?/, '').split('/');
    if (h[0] === 'sync') { applyTheme(null); return viewSync(h[1]); }
    if (h[0] === 'year') { if (h[1] && h[1] !== 'all') { applyTheme(h[1]); return viewSubject(h[1], 'exam'); } return viewYear('all'); }
    if (h[0] === 'hangar') { if (!SHOW_HANGAR) { location.replace('#/'); return; } applyTheme(null); return viewHangar(); }
    if (h[0] === 's' && h[1]) { applyTheme(h[1]); return viewSubject(h[1]); }
    if (h[0] === 'a' && h[1]) {
      try { sessionStorage.setItem('ovb-lasta', JSON.stringify({ a: h[1], t: h[2] === 't' ? h[3] : (h[2] === 'mixed' ? 'mixed' : '') })); } catch (e) { }
      if (h[1].indexOf('exam-') === 0 && !examOpen()) { location.replace(h[1] === 'exam-all' ? '#/year/all' : '#/s/' + h[1].slice(5)); return; }
      if (h[1].indexOf('exam-') === 0 && h[2] !== 'mixed') { location.replace('#/year/' + h[1].slice(5)); return; }
      if (h[1].indexOf('exam-') === 0 && h[3] === 'retry') { location.replace('#/year/' + h[1].slice(5)); return; }
      if (h[2] === 'mixed') return startQuiz(h[1], 'mixed', h[3] === 'retry' ? 'missed' : undefined);
      if (h[2] === 't' && h[3]) {
        if (h[4] === 'learn') return viewLearn(h[1], h[3], parseInt(h[5] || '0', 10) || 0);
        if (h[4] === 'test') return startQuiz(h[1], h[3]);
        if (h[4] === 'retry') return startQuiz(h[1], h[3], 'missed');
      }
      return viewAssignment(h[1]);
    }
    viewDefault();
  }
  window.__ovbTest = { checkText: checkText, fracWords: fracWords };
  // same-hash links (e.g. after replaceState) must still navigate; Avbryt cancels the saved quiz
  document.addEventListener('click', function (e) {
    var l = e.target.closest && e.target.closest('a[href^="#"]');
    if (!l) return;
    if (l.classList.contains('cancel')) {
      if (session && session.pos >= session.idxs.length) { e.preventDefault(); renderQuizEnd(); return; } // finished: show the result instead of throwing it away
      if (session && session.a && session.a.kind !== 'missions') {
        var lost = session.missed.slice();
        if (session.att && session.att.pos === session.pos && session.att.miss) lost.push(session.idxs[session.pos]);
        if (lost.length) { var cr = rec(session.a.id + '/' + session.tid); cr.burned = (cr.burned || []).concat(lost).filter(function (v, i, a) { return a.indexOf(v) === i; }); saveProgress(); }
      }
      clearSession();
    }
    if (l.getAttribute('href') === location.hash) { e.preventDefault(); schedule(); }
  });
  var routeTimer;
  function schedule() { clearTimeout(routeTimer); routeTimer = setTimeout(route, 0); }
  window.addEventListener('popstate', schedule);
  window.addEventListener('hashchange', schedule);
  migrateXP(progress); // xp is kept per device so two devices' points add up when synced
  renderRank();
  route();
  // Zero-setup sync: with a familyCode in sync-config.js every device joins automatically (unless it was disconnected on purpose).
  if (SYNC && !syncCode() && SYNC.familyCode && !lsGet('ovb-sync-off') && cleanCode(SYNC.familyCode)) lsSet(CKEY, cleanCode(SYNC.familyCode));
  if (SYNC && syncCode()) syncAndRefresh();
  setInterval(function () { if (SYNC && syncCode() && document.visibilityState === 'visible') syncAndRefresh(); }, 60000);
  window.addEventListener('online', function () { if (SYNC && syncCode()) syncAndRefresh(); });
})();

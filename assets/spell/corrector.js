/* Confident spelling correction (used by auto-correct as you type).

   Given a word the spelling engine does not know, it looks for dictionary words
   within two typing slips and scores each one by how likely the slip is (a
   doubled or missing double letter, two letters swapped, a neighbouring key, a
   vowel mix-up) and how common the word is. It only answers when ONE word is
   clearly the best; otherwise the word is left underlined for the nurse to choose.

   Runs inside the spelling worker (and in the test scripts). No network, no data
   leaves the browser. */

const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const ROW_OFFSET = [0, 0.25, 0.75];
const KEY = {};
ROWS.forEach((row, y) => { for (let i = 0; i < row.length; i++) KEY[row[i]] = [ROW_OFFSET[y] + i, y]; });
function nextKey(a, b) {
  const p = KEY[a], q = KEY[b];
  if (!p || !q) return false;
  const dx = Math.abs(p[0] - q[0]), dy = Math.abs(p[1] - q[1]);
  return dy === 0 ? dx === 1 : (dy === 1 && dx <= 0.8);
}
const isVowel = (c) => c === 'a' || c === 'e' || c === 'i' || c === 'o' || c === 'u' || c === 'y';
// letters that sound alike and are often swapped when spelling by ear
const SOUND = new Set(['cs', 'sc', 'ck', 'kc', 'sz', 'zs', 'iy', 'yi', 'gj', 'jg']);

// Costs of each kind of slip. Tuned on ~24,000 test misspellings (Wikipedia's
// common misspellings, the codespell list and typing slips of clinic words).
export const COST = {
  double: 0.45,      // a doubled letter typed once, or a single letter typed twice
  extra: 0.9,        // an extra letter
  missing: 0.9,      // a letter left out
  vowel: 0.55,       // one vowel for another (seperate, definate)
  key: 0.6,          // the key next door
  sound: 0.65,       // c/s, s/z, i/y
  other: 1.0,        // any other wrong letter
  swap: 0.55,        // two letters swapped (teh, recieve)
  first: 0.9,        // extra cost when the first letter is involved (rarely wrong)
  endE: 0.45,        // the e of a final -ed / -es left out (excoriatd, reviewd)
  vowelGap: 0.65,    // one vowel of a pair left out (anxous, previos)
  ending: 0.4        // a different word ending (-s, -d, -ing, -ly): a different word, not a slip
};
const ending = (w) => /ing$/.test(w) ? 'ing' : /ly$/.test(w) ? 'ly' : /d$/.test(w) ? 'd' : /s$/.test(w) ? 's' : '';
const last3 = (w) => w.slice(-3).split('').sort().join('');
// the same ending, or the same last letters typed in the wrong order (leakign)
const sameEnding = (t, c) => ending(t) === ending(c) || (t.length > 3 && c.length > 3 && last3(t) === last3(c));

function extraCost(t, k) {
  const ch = t[k];
  let v = (ch === t[k - 1] || ch === t[k + 1]) ? COST.double : COST.extra;
  if (k === 0) v += COST.first;
  return v;
}
function missingCost(c, k) {
  const ch = c[k];
  let v = (ch === c[k - 1] || ch === c[k + 1]) ? COST.double : COST.missing;
  if (ch === 'e' && k === c.length - 2 && (c[k + 1] === 'd' || c[k + 1] === 's')) v = Math.min(v, COST.endE);   // excoriat(e)d, chang(e)s
  else if (k > 0 && isVowel(ch) && (isVowel(c[k - 1] || '') || isVowel(c[k + 1] || ''))) v = Math.min(v, COST.vowelGap);   // anx(i)ous
  if (k === 0) v += COST.first;
  return v;
}
function subCost(t, i, c, j) {
  const a = t[i], b = c[j];
  if (a === b) return 0;
  // the double letter typed on the wrong letter: aplliance / appliance, preessing / pressing
  if ((t[i + 1] === a && c[j - 1] === b && t[i - 1] === b && c[j + 1] === a)
    || (t[i - 1] === a && c[j + 1] === b && t[i + 1] === b && c[j - 1] === a)) return COST.double;
  const k = i;
  let v;
  if (isVowel(a) && isVowel(b)) v = COST.vowel;
  else if (nextKey(a, b)) v = COST.key;
  else if (SOUND.has(a + b)) v = COST.sound;
  else v = COST.other;
  if (k === 0) v += COST.first;
  return v;
}
// Weighted Damerau–Levenshtein (optimal string alignment) from the typed word t
// to the dictionary word c.
export function slipCost(t, c) {
  const n = t.length, m = c.length;
  let prev2 = null, prev = new Float64Array(m + 1), cur;
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + missingCost(c, j - 1);
  for (let i = 1; i <= n; i++) {
    cur = new Float64Array(m + 1);
    cur[0] = prev[0] + extraCost(t, i - 1);
    for (let j = 1; j <= m; j++) {
      let v = prev[j] + extraCost(t, i - 1);
      const ins = cur[j - 1] + missingCost(c, j - 1); if (ins < v) v = ins;
      const sub = prev[j - 1] + subCost(t, i - 1, c, j - 1); if (sub < v) v = sub;
      if (i > 1 && j > 1 && t[i - 1] === c[j - 2] && t[i - 2] === c[j - 1] && t[i - 1] !== t[i - 2]) {
        const sw = prev2[j - 2] + COST.swap + (i === 2 ? COST.first * 0.5 : 0); if (sw < v) v = sw;
      }
      cur[j] = v;
    }
    prev2 = prev; prev = cur;
  }
  return prev[m];
}

// Frequency (SCOWL size) → how unusual the word is (0 = everyday word).
export const TIER_COST = { 10: 0, 20: 0.3, 35: 0.7, 40: 0.9, 50: 1.2, 55: 1.4, 60: 1.6, 70: 2.0 };
export const RARE = 2.2;          // a word we know nothing about
// weight: how much a rare word counts against; margin (+ slope per extra slip):
// how far ahead of the next word the best one must be; maxRare: never correct to
// an obscure word; maxSlip: the most change allowed, by word length.
// capital: the word starts a sentence with a capital letter (Reviewd) — it may be
// a name, so only one small slip of an everyday or clinic word is corrected.
export const PARAMS = { weight: 0.6, margin: 0.7, clinicMargin: 0.45, slope: 0.6, maxRare: 1.6, contextBoost: 0.5,
  capitalSlip: 0.6, capitalRare: 0.7,
  maxSlip: [0, 0, 0, 0, 0.6, 0.9, 1.0, 1.0, 1.1, 1.2, 1.3] };

// Words never put into a note by auto-correct (they still count as rivals, so a
// typo near one is left for the nurse to choose).
const NEVER = new Set(('fuck fucking fucked fucker fuckers fucks shit shits shitty shitting bullshit horseshit dipshit '
  + 'cunt cunts bitch bitches bitchy bastard bastards dick dicks cock cocks piss pissed pissing crap crappy twat twats '
  + 'wank wanker wankers wanking arse arses arsehole arseholes asshole assholes bollocks bugger buggered slut sluts whore '
  + 'whores fag fags faggot faggots nigger niggers nigga tits titty boob boobs pussy dildo dildos motherfucker goddamn '
  + 'jackass coon coons spic spics kike kikes homo homos tranny').split(' '));

export function createCorrector() {
  // The dictionary is a compact letter tree (typed arrays), so a search for
  // every word within two slips takes a few milliseconds.
  let cap = 1 << 18, count = 1;                 // node 0 is the root
  let ch = new Uint8Array(cap), child = new Int32Array(cap).fill(-1), sib = new Int32Array(cap).fill(-1), wid = new Int32Array(cap).fill(-1);
  const rare = [], canon = [], clinic = [];      // per word: how unusual, its spelling if not all lower-case, a clinic word?
  function grow() {
    const n = cap * 2;
    const g = (a, fill) => { const b = new a.constructor(n); if (fill != null) b.fill(fill); b.set(a); return b; };
    ch = g(ch); child = g(child, -1); sib = g(sib, -1); wid = g(wid, -1); cap = n;
  }
  function nodeFor(lw, create) {
    let node = 0;
    for (let i = 0; i < lw.length; i++) {
      const c = lw.charCodeAt(i) - 97;
      let k = child[node];
      while (k >= 0 && ch[k] !== c) k = sib[k];
      if (k < 0) {
        if (!create) return -1;
        if (count >= cap) grow();
        k = count++; ch[k] = c; child[k] = -1; wid[k] = -1;
        sib[k] = child[node]; child[node] = k;
      }
      node = k;
    }
    return node;
  }
  // isClinic: a word of the clinic's own list (stoma, flange, convex…) — a slip
  // near one is most likely that word, so it needs a smaller lead to be chosen.
  function add(word, r, isClinic) {
    word = String(word || '').trim();
    if (!/^[A-Za-z][a-z]*$/.test(word) || word.length < 2) return;
    const lw = word.toLowerCase();
    const node = nodeFor(lw, true);
    let id = wid[node];
    if (id < 0) { wid[node] = rare.length; rare.push(r); canon.push(word === lw ? null : word); clinic.push(!!isClinic); return; }
    if (word === lw) canon[id] = null;          // the lower-case form wins (esteem / Esteem)
    if (r < rare[id]) rare[id] = r;
    if (isClinic) clinic[id] = true;
  }
  // "#10" style headers mark the SCOWL size of the words that follow.
  function addTiered(text) {
    let r = RARE;
    String(text || '').split(/\r?\n/).forEach((line) => {
      line = line.trim(); if (!line) return;
      const h = /^#(\d+)$/.exec(line);
      if (h) { r = TIER_COST[h[1]] != null ? TIER_COST[h[1]] : RARE; return; }
      if (line[0] === '#') return;
      add(line, r);
    });
  }
  function addWords(list, r, isClinic) { (list || []).forEach((w) => add(w, r == null ? RARE : r, isClinic)); }
  function idOf(word) {
    const lw = String(word || '').toLowerCase();
    if (!/^[a-z]+$/.test(lw)) return -1;
    const node = nodeFor(lw, false);
    return node >= 0 ? wid[node] : -1;
  }
  function has(word) { return idOf(word) >= 0; }

  // Every dictionary word within K slips (insert, delete, change, swap).
  function search(t, K) {
    const n = t.length, tc = new Uint8Array(n);
    for (let i = 0; i < n; i++) tc[i] = t.charCodeAt(i) - 97;
    const path = new Uint8Array(n + K + 2), out = [];
    const row0 = new Int32Array(n + 1); for (let i = 0; i <= n; i++) row0[i] = i;
    function rec(node, depth, prev, prev2, prevMin) {
      const c = ch[node]; path[depth - 1] = c;
      const row = new Int32Array(n + 1); row[0] = depth;
      let min = depth;
      for (let i = 1; i <= n; i++) {
        let v = prev[i] + 1;
        const a = row[i - 1] + 1; if (a < v) v = a;
        const s = prev[i - 1] + (tc[i - 1] === c ? 0 : 1); if (s < v) v = s;
        if (prev2 && i > 1 && tc[i - 1] === path[depth - 2] && tc[i - 2] === c && tc[i - 1] !== c) { const w = prev2[i - 2] + 1; if (w < v) v = w; }
        row[i] = v; if (v < min) min = v;
      }
      if (row[n] <= K && wid[node] >= 0) {
        let s = ''; for (let i = 0; i < depth; i++) s += String.fromCharCode(path[i] + 97);
        out.push({ lw: s, id: wid[node], dist: row[n] });
      }
      if ((min <= K || prevMin + 1 <= K) && depth < n + K) for (let k = child[node]; k >= 0; k = sib[k]) rec(k, depth + 1, row, prev, min);
    }
    for (let k = child[0]; k >= 0; k = sib[k]) rec(k, 1, row0, null, 0);
    return out;
  }

  // All dictionary words within two slips of the typed word, best first.
  // context: words already in the note — a nurse who wrote "colostomy" earlier
  // most likely means it again.
  function candidates(word, extra, weight, context) {
    const t = word.toLowerCase(), w8 = weight == null ? PARAMS.weight : weight;
    const list = [], seen = new Set([t]);
    const push = (lw, id) => {
      if (seen.has(lw)) return; seen.add(lw);
      let r = id >= 0 ? rare[id] : RARE, near = id >= 0 && clinic[id];
      if (context && context.has(lw)) { r = Math.max(0, r - PARAMS.contextBoost); near = true; }
      const slip = slipCost(t, lw) + (sameEnding(t, lw) ? 0 : COST.ending);
      list.push({ word: id >= 0 && canon[id] ? canon[id] : lw, slip, rare: r, clinic: near, score: slip + w8 * r });
    };
    search(t, 2).forEach((f) => push(f.lw, f.id));
    (extra || []).forEach((s) => { const ls = String(s || '').toLowerCase(); if (/^[a-z]+$/.test(ls)) push(ls, idOf(ls)); });
    list.sort((a, b) => a.score - b.score || a.slip - b.slip);
    return list;
  }

  // The one correction we are sure about, or null.
  // extra: the engine's own suggestions (they also count as rivals).
  function decide(word, extra, params) {
    const P = Object.assign({}, PARAMS, params || {});
    const t = String(word || '');
    if (!/^[a-z]{4,}$/.test(t)) return null;
    // the engine only wants a capital letter (london → London): not ours to change
    if ((extra || []).some((s) => String(s || '').toLowerCase() === t)) return null;
    const ctx = P.context && P.context.length ? new Set(P.context.map((w) => String(w).toLowerCase())) : null;
    const list = candidates(t, extra, P.weight, ctx);
    if (!list.length) return null;
    const best = list[0], next = list[1];
    let cap = P.maxSlip[Math.min(t.length, P.maxSlip.length - 1)];
    if (P.capital) { if (t.length < 5 || best.rare > P.capitalRare) return null; cap = Math.min(cap, P.capitalSlip); }
    if (best.slip > cap) return null;
    if (best.rare > P.maxRare || NEVER.has(best.word.toLowerCase())) return null;
    const lead = (best.clinic ? P.clinicMargin : P.margin) + P.slope * Math.max(0, best.slip - COST.double);
    if (next && next.score - best.score < lead) return null;
    return { fix: best.word, slip: best.slip, alternatives: list.slice(1, 4).map((c) => c.word) };
  }

  return { add, addTiered, addWords, has, candidates, decide, size: () => rare.length };
}

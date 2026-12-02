/* Offline spelling & grammar engine for the clinical free-text editors.

   Runs Harper (assets/vendor/harper, Apache-2.0) inside this Web Worker, so the
   check never freezes typing and NO note text ever leaves the browser — there is
   no network call except downloading the engine file itself from this site.

   Messages in:  {type:'init', words:[...], groups}    -> {type:'ready'} | {type:'error',message}
                 {type:'words', words:[...]}           (adds accepted words)
                 {type:'lint', id, text}               -> {type:'lints', id, text, lints:[...]}
                 {type:'correct', id, word, context}   -> {type:'correct', id, fix|null}
   Each lint: {start,end,kind,message,problem,suggestions:[{text,kind}]}
   (kind 0 = replace, 1 = remove, 2 = insert after).
   'correct' is auto-correct: the one sure correction of a word the engine does
   not know (corrector.js), or null when it is not sure. */
import { LocalLinter, Dialect, createBinaryModuleFromUrl } from '../vendor/harper/index.js';

const ENGINE_FILE = '../vendor/harper/harper_wasm_bg.wasm.gz?v=3.2.0';
const VER = new URL(import.meta.url).search;   // same ?v= as this file, so updates arrive together
// Rules that are noise in short clinical notes (we write "3 months", "2 hrs",
// lists without Oxford commas…) — or are already covered by our own clarity tips.
const OFF = ['LongSentences', 'SpelledNumbers', 'ExpandTimeShorthands', 'BoringWords', 'FillerWords',
  'Hedging', 'AvoidContractions', 'OxfordComma', 'NoOxfordComma', 'UseTitleCase', 'NumericRangeEnDash',
  'Dashes', 'AvoidCurses',
  // guesses that misfire on correct notes ("has many stools", "the dose not given");
  // the clinic rules cover these mistakes with safer checks
  'MissingPreposition', 'DoesOrDose', 'MissingTo',
  // misfire on correct British prose (tested on the whole app manual): "re-open",
  // "post-operative", "a dropdown", "a refashioning", "applies to", "Its heading",
  // "top line", button names — the clinic rules handle these mistakes instead
  'DisjointPrefixes', 'PhrasalVerbAsCompoundNoun', 'MassNouns', 'ToTwoToo', 'ItsContraction',
  'CompoundNouns', 'MissingDeterminer', 'TheirToTheyre'];

let linter = null;
let starting = null;
let corrector = null;

async function engineUrl() {
  const res = await fetch(new URL(ENGINE_FILE, import.meta.url));
  if (!res.ok) throw new Error('The spelling engine could not be downloaded (' + res.status + ').');
  let bytes = new Uint8Array(await res.arrayBuffer());
  // Stored gzipped (8 MB instead of 20 MB). If a server already unpacked it, use it as is.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack the spelling engine.');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  if (!(bytes[0] === 0 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d)) throw new Error('The spelling engine file is damaged.');
  return URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }));
}

// Eponyms of the clinic's word list: written with a capital, but clinical words
// (a slip near one is most likely that word), not people's names.
const EPONYMS = new Set(['hartmann', 'whipple', 'pfannenstiel', 'crohn', 'hirschsprung', 'hickman']);
const POSSESSIVE = /^([A-Za-z]{3,})(['\u2019]s)$/;
function splitWord(typed) { const m = POSSESSIVE.exec(typed); return m ? { stem: m[1], tail: m[2] } : { stem: typed, tail: '' }; }
// A correction written the way the note needs it: eponyms and capitalised words keep their capital.
function shape(fix, typed) { return EPONYMS.has(String(fix).toLowerCase()) || /^[A-Z]/.test(typed) ? fix.charAt(0).toUpperCase() + fix.slice(1) : fix; }

// How unusual each word list's words are, for ranking corrections (0 = everyday).
const LIST_RARE = { 'clinical-words.txt': 0.2, 'medical-words.txt': 0.9, 'medical-terms.txt': 1.8, 'british-extra.txt': 2.2, app: 1.0, mine: 0.5 };
async function startCorrector(words, groups) {
  const mod = await import('./corrector.js' + VER);
  const c = mod.createCorrector();
  const res = await fetch(new URL('common-words.txt' + VER, import.meta.url));
  if (!res.ok) throw new Error('word frequencies unavailable');
  c.addTiered(await res.text());
  (groups || []).forEach((g) => {
    const r = LIST_RARE[g.name] != null ? LIST_RARE[g.name] : 2.2;
    for (let i = g.start; i < g.end && i < words.length; i++) {
      const w = words[i];
      if (g.name === 'clinical-words.txt' && EPONYMS.has(w.toLowerCase())) c.add(w, 0.6, true);   // Hartmann's, Crohn's: clinical words
      else if (/^[A-Z]/.test(w)) c.add(w, Math.max(r, 1.2));        // names, places and brands count as less usual
      else c.add(w, r, g.name === 'clinical-words.txt' || g.name === 'mine');
    }
  });
  corrector = c;
}

async function start(words, groups) {
  // auto-correct is optional: if its files fail, spelling & grammar still work
  const corr = startCorrector(words || [], groups).catch(() => { corrector = null; });
  const url = await engineUrl();
  const l = new LocalLinter({ binary: createBinaryModuleFromUrl(url, 'full'), dialect: Dialect.British });
  await l.setup();
  // "more easy" → "easier" is off by default in Harper; switch it on.
  const cfg = { MoreAdjective: true };
  OFF.forEach(k => { cfg[k] = false; });
  try { await l.setLintConfig(cfg); } catch (e) { /* unknown rule names in a future version — keep defaults */ }
  if (words && words.length) await l.importWords(words);
  // Warm up once so the first real check is quick.
  try { await l.lint('Stoma reviewed in clinic today.', { language: 'plaintext' }); } catch (e) {}
  linter = l;
  await corr;
}

// Auto-correct one word: lower-case words of 4+ letters (or a capitalised first
// word of a sentence) that neither our lists nor the engine know, and only when
// one correction is clearly the best. Returns the correction in lower case.
// A possessive (Harmtann's) is corrected on its stem and keeps its 's.
async function correctWord(word, context) {
  const parts = splitWord(String(word || ''));
  const fix = await correctStem(parts.stem, context);
  return fix ? shape(fix, parts.stem) + parts.tail : null;
}
async function correctStem(word, context) {
  const typed = String(word || ''), w = typed.toLowerCase();
  const capital = typed !== w;
  if (!corrector || !linter || !/^[a-z]{4,}$/.test(w) || (capital && !/^[A-Z][a-z]+$/.test(typed)) || corrector.has(w)) return null;
  const lints = await linter.lint(typed, { language: 'plaintext', dedup: false });   // as typed: the engine knows many names
  let sugs = null;
  lints.forEach((l) => {
    const k = l.lint_kind(), sp = l.span();
    if ((k === 'Spelling' || k === 'Typo') && sp.start === 0 && sp.end === typed.length) {
      sugs = l.suggestions().filter((x) => x.kind() === 0).map((x) => x.get_replacement_text());
    }
    try { sp.free(); } catch (e) {}
    try { l.free(); } catch (e) {}
  });
  if (!sugs) return null;                                  // the engine knows the word
  const d = corrector.decide(w, sugs, { context: Array.isArray(context) ? context : [], capital });
  return d ? d.fix : null;
}

function plain(lint) {
  const span = lint.span();
  const out = {
    start: span.start, end: span.end,
    kind: lint.lint_kind(), message: lint.message(), problem: lint.get_problem_text(),
    suggestions: lint.suggestions().slice(0, 6).map(s => ({ text: s.get_replacement_text(), kind: s.kind() }))
  };
  try { span.free(); } catch (e) {}
  return out;
}

// The engine's own dictionary has no clinic words, so for an unknown word it
// often has nothing to offer (Harmtann's, Volvsus). Add the corrector's nearest
// words (within two typing slips, clinic words ranked first), and mark a word
// whose nearest match is a clinic word: the app then checks it even when it is
// written with a capital in mid-sentence (where it would otherwise be taken for a name).
function enrich(text, lints) {
  if (!corrector) return lints;
  const ctx = new Set((String(text).toLowerCase().match(/[a-z]{4,}/g) || []).slice(0, 400));
  lints.forEach((l) => {
    if (l.kind !== 'Spelling' && l.kind !== 'Typo') return;
    const typed = String(text).slice(l.start, l.end), parts = splitWord(typed), ls = parts.stem.toLowerCase();
    if (!/^[a-z]{4,}$/.test(ls) || corrector.has(ls)) return;
    const own = (l.suggestions || []).filter((x) => x.kind === 0).map((x) => String(x.text).replace(/['\u2019]s$/i, ''));
    const list = corrector.candidates(ls, own, undefined, ctx).filter((c) => c.slip <= 2.05).slice(0, 4);
    if (!list.length) return;
    const ours = list.map((c) => ({ text: shape(c.word, parts.stem) + parts.tail, kind: 0 }));
    const seen = new Set();
    l.suggestions = ours.concat(l.suggestions || []).filter((x) => { const k = x.kind + '|' + x.text; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
    l.clinic = !!(list[0].clinic && ls.length >= 5);
  });
  return lints;
}

let queue = Promise.resolve();
self.onmessage = (event) => {
  const msg = event.data || {};
  queue = queue.then(async () => {
    try {
      if (msg.type === 'init') {
        if (!starting) starting = start(msg.words || [], msg.groups);
        await starting;
        self.postMessage({ type: 'ready' });
      } else if (msg.type === 'words') {
        if (starting) await starting;
        if (linter && msg.words && msg.words.length) await linter.importWords(msg.words);
        if (corrector && msg.words) msg.words.forEach((w) => corrector.add(w, LIST_RARE.mine, true));
      } else if (msg.type === 'correct') {
        if (starting) await starting;
        self.postMessage({ type: 'correct', id: msg.id, word: msg.word, fix: await correctWord(msg.word, msg.context) });
      } else if (msg.type === 'lint') {
        if (starting) await starting;
        if (!linter) throw new Error('not ready');
        // dedup off: with it on, a lint over a whole sentence hides the spelling
        // mistakes inside it; overlaps are sorted out in the app instead
        const lints = await linter.lint(String(msg.text || ''), { language: 'plaintext', dedup: false });
        const out = enrich(String(msg.text || ''), lints.map(plain));
        lints.forEach(l => { try { l.free(); } catch (e) {} });
        self.postMessage({ type: 'lints', id: msg.id, text: msg.text, lints: out });
      }
    } catch (e) {
      self.postMessage({ type: 'error', id: msg.id, message: String((e && e.message) || e) });
    }
  });
};

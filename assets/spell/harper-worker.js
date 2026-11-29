/* Offline spelling & grammar engine for the clinical free-text editors.

   Runs Harper (assets/vendor/harper, Apache-2.0) inside this Web Worker, so the
   check never freezes typing and NO note text ever leaves the browser — there is
   no network call except downloading the engine file itself from this site.

   Messages in:  {type:'init', words:[...]}            -> {type:'ready'} | {type:'error',message}
                 {type:'words', words:[...]}           (adds accepted words)
                 {type:'lint', id, text}               -> {type:'lints', id, text, lints:[...]}
   Each lint: {start,end,kind,message,problem,suggestions:[{text,kind}]}
   (kind 0 = replace, 1 = remove, 2 = insert after). */
import { LocalLinter, Dialect, createBinaryModuleFromUrl } from '../vendor/harper/index.js';

const ENGINE_FILE = '../vendor/harper/harper_wasm_bg.wasm.gz?v=3.2.0';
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

async function start(words) {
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

let queue = Promise.resolve();
self.onmessage = (event) => {
  const msg = event.data || {};
  queue = queue.then(async () => {
    try {
      if (msg.type === 'init') {
        if (!starting) starting = start(msg.words || []);
        await starting;
        self.postMessage({ type: 'ready' });
      } else if (msg.type === 'words') {
        if (starting) await starting;
        if (linter && msg.words && msg.words.length) await linter.importWords(msg.words);
      } else if (msg.type === 'lint') {
        if (starting) await starting;
        if (!linter) throw new Error('not ready');
        // dedup off: with it on, a lint over a whole sentence hides the spelling
        // mistakes inside it; overlaps are sorted out in the app instead
        const lints = await linter.lint(String(msg.text || ''), { language: 'plaintext', dedup: false });
        const out = lints.map(plain);
        lints.forEach(l => { try { l.free(); } catch (e) {} });
        self.postMessage({ type: 'lints', id: msg.id, text: msg.text, lints: out });
      }
    } catch (e) {
      self.postMessage({ type: 'error', id: msg.id, message: String((e && e.message) || e) });
    }
  });
};

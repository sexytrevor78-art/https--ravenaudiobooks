// Raven Audiobooks: a Stremio-compatible addon (works in Stremio and in Lumo).
//   * Raven Originals: the stories of Trevor Ambrose, with a built-in reader that reads them aloud
//     (and plays recorded audio instead, if you add mp3 files to the audio folder).
//   * LibriVox: free public-domain audiobooks (new recordings, classic authors, search).
// Node 18+, no dependencies. Optional environment variable: PORT.
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 7000;
const STORIES = JSON.parse(fs.readFileSync(path.join(__dirname, "stories.json"), "utf8"));
const BY = Object.fromEntries(STORIES.map(s => [s.slug, s]));
// Posters live in ONE file (posters.js). If it is missing, the posters folder is used; if that is missing too, a poster is drawn on the fly.
let EMB = {};
if (!process.env.RAVEN_NO_POSTERS) { try { EMB = require("./posters.js"); } catch (_) {} }
const imgCache = new Map();
function posterFile(slug) {
  if (imgCache.has(slug)) return imgCache.get(slug);
  let r = null;
  if (EMB[slug]) r = { buf: Buffer.from(EMB[slug], "base64"), type: slug === "_logo" ? "image/png" : "image/jpeg" };
  else if (!process.env.RAVEN_NO_POSTERS) {
    const f = path.join(__dirname, slug === "_logo" ? "logo.png" : path.join("posters", slug + ".png"));
    if (fs.existsSync(f)) r = { buf: fs.readFileSync(f), type: "image/png" };
  }
  if (r) imgCache.set(slug, r);
  return r;
}
const PAL = { horror: ["#241038", "#08040f", "#c9a0ff"], crime: ["#400e14", "#0a0305", "#ff6b6b"], faith: ["#422e0c", "#0b0805", "#ffd27a"], comedy: ["#103a40", "#050f12", "#ffcf5c"], romance: ["#3c1030", "#0d0410", "#ff9ccf"], librivox: ["#0e2242", "#040812", "#7dbeff"] };
function svgPoster(title, pal) {
  const [a, b, c] = PAL[pal] || PAL.horror, lines = [];
  let cur = "";
  for (const w of String(title).split(" ")) { if ((cur + " " + w).trim().length > 15 && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); }
  lines.push(cur);
  const x = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="600" height="900" fill="url(#g)"/><circle cx="430" cy="240" r="110" fill="${c}" opacity=".85"/><circle cx="480" cy="225" r="110" fill="${a}"/><text x="300" y="70" text-anchor="middle" font-family="Georgia,serif" font-size="18" letter-spacing="4" fill="${c}">RAVEN AUDIOBOOKS</text>${lines.map((l, i) => `<text x="300" y="${650 + i * 62}" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="54" fill="#f6f2ea">${x(l)}</text>`).join("")}<text x="300" y="${650 + lines.length * 62 + 20}" text-anchor="middle" font-family="Georgia,serif" font-size="18" letter-spacing="2" fill="${c}">A STORY BY TREVOR AMBROSE</text></svg>`;
}
const GENRES = ["Crime & Thriller", "Horror & Supernatural", "Romance & Drama", "Faith & Inspiration", "Comedy"];
const LV = "https://librivox.org/api/feed/audiobooks";
const AUTHORS = {
  "Edgar Allan Poe": "Poe", "Bram Stoker": "Stoker", "Mary Shelley": "Shelley", "H. P. Lovecraft": "Lovecraft",
  "Arthur Conan Doyle": "Doyle", "Oscar Wilde": "Wilde", "Robert Louis Stevenson": "Stevenson", "Washington Irving": "Irving",
  "Sheridan Le Fanu": "Le Fanu", "Algernon Blackwood": "Blackwood", "Jane Austen": "Austen", "Charles Dickens": "Dickens",
  "Mark Twain": "Twain", "H. G. Wells": "Wells", "Jules Verne": "Verne", "Lewis Carroll": "Carroll", "Jack London": "London",
  "Alexandre Dumas": "Dumas"
};
const PAGE = 40;
const AUDIO_EXT = [".mp3", ".m4a", ".ogg", ".wav"];
const MIME = { ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".wav": "audio/wav", ".png": "image/png", ".jpg": "image/jpeg" };

// ---------- small helpers ----------
const cache = new Map();
async function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.val;
  const val = await fn();
  if (val !== null && val !== undefined) { cache.set(key, { val, exp: Date.now() + ttl }); if (cache.size > 500) cache.delete(cache.keys().next().value); }
  return val;
}
async function getText(url, ms = 12000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { "user-agent": "RavenAudiobooks/1.0" } });
    if (!r.ok) return null;
    return await r.text();
  } catch (_) { return null; } finally { clearTimeout(t); }
}
async function getJson(url) { const t = await getText(url); if (!t) return null; try { return JSON.parse(t); } catch (_) { return null; } }
const strip = s => String(s || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const https_ = u => String(u || "").replace(/^http:\/\//i, "https://");
const baseOf = req => {
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
};
function send(res, code, body, type = "application/json", extra = {}) {
  res.writeHead(code, { "Content-Type": type + (type.startsWith("text/") || type === "application/json" ? "; charset=utf-8" : ""), "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Cache-Control": type === "application/json" ? "public, max-age=900" : "no-cache", ...extra });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const parseExtra = str => {
  const out = {};
  for (const part of String(str || "").split("&")) { const i = part.indexOf("="); if (i > 0) { try { out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1)); } catch (_) {} } }
  return out;
};

// ---------- Raven Originals ----------
const audioDir = path.join(__dirname, "audio");
function audioFor(slug, n) {
  for (const ext of AUDIO_EXT) {
    const p = path.join(audioDir, slug, n + ext);
    if (fs.existsSync(p)) return `${slug}/${n}${ext}`;
  }
  return null;
}
function ravenStub(s, base) {
  return {
    id: "raven:" + s.slug, type: "series", name: s.title, poster: `${base}/poster/${s.slug}.jpg`, posterShape: "poster",
    description: s.blurb, genres: s.genres, releaseInfo: "Raven Original"
  };
}
function ravenMeta(s, base) {
  const note = s.note ? ` ${s.note}` : "";
  return {
    ...ravenStub(s, base),
    description: `${s.blurb}\n\nA story by ${s.author}. ${s.chapters.length} chapter${s.chapters.length === 1 ? "" : "s"}, about ${s.minutes} minutes.${note}`,
    runtime: `${s.minutes} min`,
    videos: s.chapters.map((c, i) => ({
      id: `raven:${s.slug}:1:${i + 1}`, season: 1, episode: i + 1, title: c.title,
      overview: (c.paragraphs[0] || "").slice(0, 200), released: new Date(Date.UTC(2024, 0, 1 + i)).toISOString()
    }))
  };
}
function ravenStreams(s, n, base) {
  const out = [];
  const a = audioFor(s.slug, n);
  if (a) out.push({ name: "🎙 Narrated", title: "Recorded audio", url: `${base}/audio/${a}` });
  out.push({ name: "🎧 Raven Reader", title: "Listen with your device voice", externalUrl: `${base}/read/${s.slug}?c=${n}`, behaviorHints: { lumoEmbed: true } });
  out.push({ name: "📖 Read", title: "Read the text", externalUrl: `${base}/read/${s.slug}?c=${n}&mode=text`, behaviorHints: { lumoEmbed: true } });
  return out;
}
function ravenSearch(q) {
  const k = q.toLowerCase().trim();
  if (!k) return [];
  const score = s => {
    const t = s.title.toLowerCase();
    if (t === k) return 100;
    if (t.startsWith(k)) return 90;
    if (t.includes(k)) return 80;
    if (s.genres.join(" ").toLowerCase().includes(k) || s.blurb.toLowerCase().includes(k)) return 50;
    if (s.chapters.some(c => c.title.toLowerCase().includes(k))) return 40;
    if (s.chapters.some(c => c.paragraphs.some(p => p.toLowerCase().includes(k)))) return 20;
    return 0;
  };
  return STORIES.map(s => ({ s, sc: score(s) })).filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc || a.s.order - b.s.order).map(x => x.s);
}

// ---------- LibriVox ----------
async function lvImage(ident) {
  return cached("lvimg:" + ident, 24 * 3600e3, async () => {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
    try {
      const r = await fetch("https://archive.org/services/img/" + encodeURIComponent(ident), { signal: c.signal, redirect: "follow" });
      if (!r.ok) return null;
      const type = (r.headers && r.headers.get && r.headers.get("content-type")) || "";
      if (!/^image\//.test(type)) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      return buf.length > 200 && buf.length < 2e6 ? { buf, type } : null;
    } catch (_) { return null; } finally { clearTimeout(t); }
  });
}
async function lvBooks(query) {
  const qs = Object.entries({ format: "json", ...query }).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%5E/g, "^")}`).join("&");
  const d = await cached("lv:" + qs, 3600e3, async () => (await getJson(`${LV}?${qs}`)) || { books: [] });
  return Array.isArray(d && d.books) ? d.books : [];
}
const lvIdent = b => { const m = String(b.url_iarchive || "").match(/details\/([^/?#]+)/); return m ? m[1] : ""; };
function lvStub(b, base) {
  const id = lvIdent(b);
  const authors = (b.authors || []).map(a => `${a.first_name || ""} ${a.last_name || ""}`.trim()).filter(Boolean).join(", ");
  return {
    id: "lv:" + b.id, type: "series", name: b.title,
    poster: id ? `${base}/lvposter/${id}.jpg` : `${base}/poster/librivox.jpg`, posterShape: "poster",
    description: (authors ? `By ${authors}. ` : "") + strip(b.description).slice(0, 280), releaseInfo: b.language || "LibriVox"
  };
}
async function lvBook(id) {
  return cached("lvbook:" + id, 6 * 3600e3, async () => {
    for (const u of [`${LV}?format=json&id=${id}&extended=1`, `${LV}/id/${id}?format=json&extended=1`]) {
      const d = await getJson(u);
      const b = d && Array.isArray(d.books) && d.books.find(x => String(x.id) === String(id));
      if (b) return b;
    }
    return null;
  });
}
function parseRss(xml) {
  const items = [];
  for (const m of String(xml).matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const it = m[0];
    const enc = it.match(/<enclosure[^>]*\burl=["']([^"']+)["']/i);
    if (!enc) continue;
    const t = it.match(/<title>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/title>/i);
    items.push({ title: strip(t ? t[1] : "Chapter " + (items.length + 1)), url: https_(enc[1].replace(/&amp;/g, "&")) });
  }
  return items;
}
async function lvChapters(b) {
  return cached("lvch:" + b.id, 6 * 3600e3, async () => {
    const rss = await getText(b.url_rss || `https://librivox.org/rss/${b.id}`);
    let items = rss ? parseRss(rss) : [];
    if (!items.length && Array.isArray(b.sections) && b.sections.some(s => s.listen_url)) {
      items = b.sections.filter(s => s.listen_url).map((s, i) => ({ title: strip(s.title) || "Chapter " + (i + 1), url: https_(s.listen_url) }));
    }
    const ident = lvIdent(b);
    if (!items.length && ident) {
      const meta = await getJson(`https://archive.org/metadata/${ident}`);
      let files = ((meta && meta.files) || []).filter(f => /\.mp3$/i.test(f.name));
      const small = files.filter(f => /64kb/i.test(f.name));
      if (small.length) files = small;
      items = files.sort((x, y) => x.name.localeCompare(y.name)).map((f, i) => ({ title: strip(f.title) || "Chapter " + (i + 1), url: `https://archive.org/download/${ident}/${encodeURIComponent(f.name)}` }));
    }
    return items.length ? items : null;
  });
}
async function lvMeta(id, base) {
  const b = await lvBook(id);
  if (!b) return null;
  const ch = (await lvChapters(b)) || [];
  const stub = lvStub(b, base);
  return {
    ...stub, description: stub.description + (b.totaltime ? `\n\nLength: ${b.totaltime}. Free public-domain recording from LibriVox.` : "\n\nFree public-domain recording from LibriVox."),
    runtime: b.totaltime || undefined,
    videos: ch.map((c, i) => ({ id: `lv:${b.id}:1:${i + 1}`, season: 1, episode: i + 1, title: c.title, released: new Date(Date.UTC(2024, 0, 1 + i)).toISOString() }))
  };
}

// ---------- manifest & catalogs ----------
const manifest = base => ({
  id: "community.raven.audiobooks", version: "1.0.0", name: "Raven Audiobooks",
  description: "Original stories by Trevor Ambrose with a read-aloud reader, plus free public-domain audiobooks from LibriVox.",
  logo: `${base}/logo.png`, resources: ["catalog", "meta", "stream"], types: ["series"], idPrefixes: ["raven:", "lv:"],
  catalogs: [
    { type: "series", id: "raven", name: "Raven Originals", extra: [{ name: "genre", options: GENRES }, { name: "skip" }] },
    { type: "series", id: "lv-new", name: "LibriVox · New recordings", extra: [{ name: "skip" }] },
    { type: "series", id: "lv-author", name: "LibriVox · Classic authors", extra: [{ name: "genre", options: Object.keys(AUTHORS), isRequired: true }, { name: "skip" }] },
    { type: "series", id: "search", name: "Raven & LibriVox search", extra: [{ name: "search", isRequired: true }] }
  ],
  behaviorHints: { configurable: false }
});

async function catalog(id, extra, base) {
  const skip = Math.max(0, parseInt(extra.skip, 10) || 0);
  if (id === "raven") {
    let list = STORIES.slice().sort((a, b) => a.order - b.order);
    if (extra.genre) list = list.filter(s => s.genres.includes(extra.genre));
    return list.slice(skip, skip + 100).map(s => ravenStub(s, base));
  }
  if (id === "lv-new") {
    for (const days of [45, 120, 365]) {
      const since = Math.floor(Date.now() / 1000) - days * 86400;
      const books = await lvBooks({ since, limit: PAGE, offset: skip });
      if (books.length) return books.map(b => lvStub(b, base));
    }
    return [];
  }
  if (id === "lv-author") {
    const last = AUTHORS[extra.genre || Object.keys(AUTHORS)[0]];
    if (!last) return [];
    return (await lvBooks({ author: last, limit: PAGE, offset: skip })).map(b => lvStub(b, base));
  }
  if (id === "search") {
    const q = String(extra.search || "").trim();
    if (!q) return [];
    const mine = ravenSearch(q).map(s => ravenStub(s, base));
    const lastWord = q.split(/\s+/).pop();
    const [byTitle, byAuthor] = await Promise.all([lvBooks({ title: "^" + q, limit: 20 }), lvBooks({ author: lastWord, limit: 20 })]);
    const seen = new Set(), out = [...mine];
    for (const b of [...byTitle, ...byAuthor]) { if (seen.has(b.id)) continue; seen.add(b.id); out.push(lvStub(b, base)); }
    return out;
  }
  return [];
}

// ---------- reader page ----------
const readerHtml = (s, startChapter, textOnly) => {
  const data = JSON.stringify({ slug: s.slug, title: s.title, author: s.author, chapters: s.chapters.map(c => ({ title: c.title, paragraphs: c.paragraphs })) }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark">
<title>${s.title.replace(/</g, "&lt;")} · Raven Reader</title>
<style>
:root{--bg:#0d0a14;--pan:#171226;--line:#2c2342;--tx:#f1ecf8;--mu:#a79bc0;--ac:#c9a0ff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:18px/1.7 Georgia,'Times New Roman',serif}
header{position:sticky;top:0;z-index:5;background:#0d0a14ee;backdrop-filter:blur(8px);border-bottom:1px solid var(--line);padding:10px 14px}
h1{font-size:17px;margin:0 0 6px;letter-spacing:.5px}h1 small{color:var(--mu);font-weight:400;font-size:12px;margin-left:6px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button,select{background:var(--pan);color:var(--tx);border:1px solid var(--line);border-radius:10px;padding:9px 12px;font:15px system-ui,sans-serif;touch-action:manipulation}
button.main{background:var(--ac);color:#1a0d2b;border:0;font-weight:700;min-width:96px}select{max-width:100%}
label{font:13px system-ui,sans-serif;color:var(--mu)}
main{max-width:720px;margin:0 auto;padding:16px 16px 120px}
h2{font-size:22px;margin:6px 0 14px}
p{margin:0 0 1.1em;padding:4px 8px;border-radius:8px;border-left:3px solid transparent;cursor:pointer}
p.on{background:#241a3a;border-left-color:var(--ac)}p.brk{text-align:center;color:var(--mu);cursor:default}
#msg{font:14px system-ui,sans-serif;color:var(--mu);margin-top:8px}
</style></head><body>
<header><h1>${s.title.replace(/</g, "&lt;")}<small>by ${s.author}</small></h1>
<div class="row"><select id="ch" aria-label="Chapter"></select><button id="prev" aria-label="Previous chapter">⏮</button><button id="next" aria-label="Next chapter">⏭</button></div>
<div class="row" id="ctl" style="margin-top:8px"><button class="main" id="play">▶ Listen</button><button id="back" aria-label="Back one paragraph">⟲</button><button id="fwd" aria-label="Forward one paragraph">⟳</button>
<select id="rate" aria-label="Speed"><option>0.75</option><option>0.9</option><option selected>1</option><option>1.15</option><option>1.3</option><option>1.5</option><option>1.75</option></select>
<select id="voice" aria-label="Voice"></select>
<select id="slp" aria-label="Sleep timer"><option value="0">Sleep: off</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">60 min</option><option value="end">End of chapter</option></select>
<label><input type="checkbox" id="auto" checked> next chapter</label>
<button id="fs" aria-label="Text size">Aa</button></div>
<div id="msg"></div></header>
<main><h2 id="ct"></h2><div id="txt"></div></main>
<script id="data" type="application/json">${data}</script>
<script>
(()=>{
const D=JSON.parse(document.getElementById('data').textContent),$=id=>document.getElementById(id),KEY='raven:'+D.slug;
const TEXTONLY=${textOnly ? "true" : "false"},SS=window.speechSynthesis;let S={};try{S=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
let c=Math.min(Math.max(${startChapter}>0?${startChapter}-1:(S.c||0),0),D.chapters.length-1),pi=(${startChapter}?0:(S.i||0)),playing=false,tok=0,chunks=[],sleepT=null,sleepEnd=false,fsz=S.fs||18;
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify({c,i:pi,rate:$('rate').value,voice:$('voice').value,auto:$('auto').checked,fs:fsz}))}catch(e){}};
D.chapters.forEach((x,i)=>{const o=document.createElement('option');o.value=i;o.textContent=(i+1)+'. '+x.title;$('ch').appendChild(o)});
const talk=t=>/[A-Za-z0-9]/.test(t);
function render(){const ch=D.chapters[c];$('ct').textContent=ch.title;$('ch').value=c;$('txt').innerHTML='';
 ch.paragraphs.forEach((t,i)=>{const p=document.createElement('p');p.textContent=talk(t)?t:'* * *';if(!talk(t))p.className='brk';p.dataset.i=i;p.onclick=()=>{if(talk(t)){pi=i;if(playing)speakFrom();else mark()}};$('txt').appendChild(p)});mark(true)}
function mark(noScroll){document.querySelectorAll('#txt p').forEach(p=>p.classList.toggle('on',+p.dataset.i===pi));const p=document.querySelector('#txt p.on');if(p&&!noScroll)p.scrollIntoView({block:'center',behavior:'smooth'});save()}
function split(t){const out=[];let cur='';for(const s of t.split(/(?<=[.!?…])\\s+/)){if((cur+' '+s).length>200&&cur){out.push(cur.trim());cur=s}else cur+=' '+s}if(cur.trim())out.push(cur.trim());return out}
const isPoem=()=>/poem/i.test(D.chapters[c].title);
function speakFrom(){if(!SS)return;SS.cancel();const my=++tok;const ch=D.chapters[c];
 const next=()=>{if(my!==tok||!playing)return;if(pi>=ch.paragraphs.length){endChapter();return}const t=ch.paragraphs[pi];if(!talk(t)){pi++;next();return}mark();chunks=split(t);say(0,my)};
 const say=(k,my)=>{if(my!==tok||!playing)return;if(k>=chunks.length){pi++;setTimeout(()=>next(),isPoem()?750:120);return}
  const u=new SpeechSynthesisUtterance(chunks[k]);u.rate=+$('rate').value;const v=SS.getVoices().find(x=>x.voiceURI===$('voice').value||x.name===$('voice').value);if(v){u.voice=v;u.lang=v.lang}
  u.onend=()=>say(k+1,my);u.onerror=e=>{if(my===tok&&e.error!=='interrupted'&&e.error!=='canceled'){$('msg').textContent='The voice stopped. Tap Listen to continue.';stop()}};SS.speak(u)};
 next()}
function endChapter(){if(sleepEnd){sleepEnd=false;$('slp').value='0';stop();$('msg').textContent='Sleep timer: stopped at the end of the chapter.';return}
 if($('auto').checked&&c<D.chapters.length-1){c++;pi=0;render();speakFrom()}else{stop();$('msg').textContent=c>=D.chapters.length-1?'The end.':'Chapter finished.'}}
function play(){if(!SS){$('msg').textContent='This browser cannot read aloud, but you can still read the text.';return}playing=true;$('play').textContent='⏸ Pause';$('msg').textContent='';speakFrom()}
function stop(){playing=false;tok++;if(SS)SS.cancel();$('play').textContent='▶ Listen';save()}
$('play').onclick=()=>playing?stop():play();
$('back').onclick=()=>{pi=Math.max(0,pi-1);mark();if(playing)speakFrom()};$('fwd').onclick=()=>{pi=Math.min(D.chapters[c].paragraphs.length-1,pi+1);mark();if(playing)speakFrom()};
const go=n=>{if(n<0||n>=D.chapters.length)return;c=n;pi=0;render();if(playing)speakFrom()};
$('prev').onclick=()=>go(c-1);$('next').onclick=()=>go(c+1);$('ch').onchange=()=>go(+$('ch').value);
$('rate').onchange=()=>{save();if(playing)speakFrom()};$('voice').onchange=()=>{save();if(playing)speakFrom()};$('auto').onchange=save;
$('slp').onchange=()=>{clearTimeout(sleepT);sleepEnd=false;const v=$('slp').value;if(v==='end')sleepEnd=true;else if(+v)sleepT=setTimeout(()=>{stop();$('slp').value='0';$('msg').textContent='Sleep timer: paused.'},+v*60000)};
$('fs').onclick=()=>{fsz=fsz>=28?16:fsz+3;document.body.style.fontSize=fsz+'px';save()};
function voices(){if(!SS)return;const L=SS.getVoices();if(!L.length)return;const cur=$('voice').value||S.voice;$('voice').innerHTML='';
 const pref=L.filter(v=>/^en/i.test(v.lang)),rest=L.filter(v=>!/^en/i.test(v.lang));
 [...pref,...rest].forEach(v=>{const o=document.createElement('option');o.value=v.voiceURI||v.name;o.textContent=v.name+' ('+v.lang+')';$('voice').appendChild(o)});
 if(cur&&[...$('voice').options].some(o=>o.value===cur))$('voice').value=cur}
if(SS){voices();SS.onvoiceschanged=voices}
if(S.rate)$('rate').value=S.rate;if(S.auto===false)$('auto').checked=false;document.body.style.fontSize=fsz+'px';
if(TEXTONLY||!SS){$('ctl').style.display='none';if(!SS&&!TEXTONLY)$('msg').textContent='This browser cannot read aloud, but you can still read the text.'}
window.addEventListener('pagehide',()=>{if(SS)SS.cancel();save()});
render();window.__raven={get:()=>({c,pi,playing})};
})();
</script></body></html>`;
};

const landing = (base) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Raven Audiobooks</title>
<style>body{font-family:Georgia,serif;background:#0d0a14;color:#f1ecf8;max-width:680px;margin:0 auto;padding:28px 18px;line-height:1.6}a{color:#c9a0ff}h1{letter-spacing:2px}.u{background:#171226;border:1px solid #2c2342;padding:12px;border-radius:10px;word-break:break-all;font:14px monospace}li{margin:.3em 0}</style></head>
<body><h1>🪶 RAVEN AUDIOBOOKS</h1><p>Original stories by Trevor Ambrose with a read-aloud reader, plus free public-domain audiobooks from LibriVox.</p>
<p>Add this link to Lumo (Addons) or Stremio:</p><div class="u">${base}/manifest.json</div>
<h2>The stories</h2><ol>${STORIES.slice().sort((a, b) => a.order - b.order).map(s => `<li><a href="/read/${s.slug}">${s.title}</a> <small>· ${s.chapters.length} ch · ${s.minutes} min</small></li>`).join("")}</ol></body></html>`;

function serveFile(req, res, file, type, long) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: "Not found" });
    const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    const head = { "Content-Type": type, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*", "Cache-Control": long ? "public, max-age=86400" : "no-cache" };
    if (range && (range[1] || range[2])) {
      let a = range[1] ? parseInt(range[1], 10) : st.size - parseInt(range[2], 10), b = range[1] && range[2] ? parseInt(range[2], 10) : st.size - 1;
      b = Math.min(b, st.size - 1);
      if (a > b || a < 0) { res.writeHead(416, { "Content-Range": `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...head, "Content-Range": `bytes ${a}-${b}/${st.size}`, "Content-Length": b - a + 1 });
      return fs.createReadStream(file, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { ...head, "Content-Length": st.size });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, "");
  const u = new URL(req.url, "http://x"), p = u.pathname, base = baseOf(req);
  try {
    if (p === "/health") return send(res, 200, { ok: true, stories: STORIES.length, chapters: STORIES.reduce((n, s) => n + s.chapters.length, 0) });
    if (p === "/manifest.json") return send(res, 200, manifest(base), "application/json", { "Cache-Control": "no-store" });
    if (p === "/") return send(res, 200, landing(base), "text/html");
    if (p === "/logo.png") { const f = posterFile("_logo"); return f ? send(res, 200, f.buf, f.type, { "Cache-Control": "public, max-age=86400" }) : send(res, 404, { error: "Not found" }); }
    let m = p.match(/^\/poster\/([a-z0-9-]+)\.(?:png|jpg)$/);
    if (m) {
      const f = posterFile(m[1]);
      if (f) return send(res, 200, f.buf, f.type, { "Cache-Control": "public, max-age=86400" });
      if (BY[m[1]]) return send(res, 200, svgPoster(BY[m[1]].title, BY[m[1]].palette), "image/svg+xml", { "Cache-Control": "public, max-age=3600" });
      if (m[1] === "librivox") return send(res, 200, svgPoster("LibriVox", "librivox"), "image/svg+xml", { "Cache-Control": "public, max-age=3600" });
      return send(res, 404, { error: "Not found" });
    }
    m = p.match(/^\/lvposter\/([A-Za-z0-9_.-]+)\.jpg$/);
    if (m) {
      const img = await lvImage(m[1]);
      if (img) return send(res, 200, img.buf, img.type, { "Cache-Control": "public, max-age=86400" });
      const f = posterFile("librivox");
      return f ? send(res, 200, f.buf, f.type, { "Cache-Control": "public, max-age=3600" }) : send(res, 200, svgPoster("LibriVox", "librivox"), "image/svg+xml");
    }
    m = p.match(/^\/audio\/([a-z0-9-]+)\/(\d+\.(?:mp3|m4a|ogg|wav))$/);
    if (m) return serveFile(req, res, path.join(audioDir, m[1], m[2]), MIME[path.extname(m[2])], false);
    m = p.match(/^\/read\/([a-z0-9-]+)$/);
    if (m) {
      const s = BY[m[1]];
      if (!s) return send(res, 404, "Story not found", "text/plain");
      return send(res, 200, readerHtml(s, Math.max(0, parseInt(u.searchParams.get("c"), 10) || 0), u.searchParams.get("mode") === "text"), "text/html");
    }
    m = p.match(/^\/catalog\/([^/]+)\/([^/]+?)(?:\/([^/]+?))?\.json$/);
    if (m) {
      if (m[1] !== "series") return send(res, 200, { metas: [] });
      return send(res, 200, { metas: await catalog(m[2], parseExtra(m[3] || ""), base) });
    }
    m = p.match(/^\/meta\/([^/]+)\/([^/]+)\.json$/);
    if (m) {
      const id = decodeURIComponent(m[2]);
      let meta = null;
      if (id.startsWith("raven:") && BY[id.slice(6)]) meta = ravenMeta(BY[id.slice(6)], base);
      else if (id.startsWith("lv:")) meta = await lvMeta(id.slice(3), base);
      return meta ? send(res, 200, { meta }) : send(res, 200, { meta: null });
    }
    m = p.match(/^\/stream\/([^/]+)\/([^/]+)\.json$/);
    if (m) {
      const id = decodeURIComponent(m[2]);
      let r = id.match(/^raven:([a-z0-9-]+):1:(\d+)$/);
      if (r && BY[r[1]] && +r[2] >= 1 && +r[2] <= BY[r[1]].chapters.length) return send(res, 200, { streams: ravenStreams(BY[r[1]], +r[2], base) });
      r = id.match(/^lv:(\d+):1:(\d+)$/);
      if (r) {
        const b = await lvBook(r[1]), ch = b && await lvChapters(b), c = ch && ch[+r[2] - 1];
        if (c) return send(res, 200, { streams: [{ name: "LibriVox", title: c.title, url: c.url }] });
      }
      return send(res, 200, { streams: [] });
    }
    return send(res, 404, { error: "Not found" });
  } catch (e) {
    console.error(e);
    return send(res, 200, { metas: [], streams: [], meta: null });
  }
});
if (require.main === module) server.listen(PORT, () => console.log(`Raven Audiobooks listening on ${PORT}; ${STORIES.length} stories`));
module.exports = { server, parseRss, ravenSearch };

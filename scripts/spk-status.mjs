// SPK Kurul Bülteni metninden fon durumu kararları (saf fonksiyonlar; indirme ve yazma kap-bulletin.mjs'de).
// Bültenler fon kodunu çoğu zaman yazmaz, yalnız unvanı verir: unvanlar TEFAS'taki adlarla katlanarak eşleştirilir.
// Tanınan kararlar (17.09.2026 - 27.11.2026 bültenlerindeki kalıplar):
//   tasfiye  "aşağıda ünvanlarına yer verilen ... tasfiye ettirilmesine" + liste (2026/60, güncel liste 2026/61)
//   tasfiye  "... kurucusu olduğu ... dışındaki yatırım fonları ... tasfiyesi için ... görevlendirilmesine" (2026/75: şirketin öbür bütün fonları)
//   tasfiye  "tasfiye edilmelerine izin verilmesi ... karşılanmıştır" + liste (kurucunun kendi talebi)
//   kapali   "... kurucusu olduğu ... tüm yatırım fonlarının ... işleme kapatılmasına" (2026/60: şirket bazında)
//   acik     "... alım ve satım işlemlerine açılabilmesine karar verilmiştir" + kodlu liste (2026/86)
export const PARSER_VERSION = 2; // kalıplar değişince artır: işlenmiş bültenler yeniden okunur

const MAP = { ı: "I", i: "I", İ: "I", I: "I", ş: "S", Ş: "S", ğ: "G", Ğ: "G", ü: "U", Ü: "U", ö: "O", Ö: "O", ç: "C", Ç: "C", â: "A", Â: "A", î: "I", Î: "I", û: "U", Û: "U" };
const up = (s) => s.replace(/[ıiİIşŞğĞüÜöÖçÇâÂîÎûÛ]/g, (c) => MAP[c]).toUpperCase().replace(/\s+/g, " ").trim();
// "(TL)" ve "(HİSSE SENEDİ YOĞUN FON)" ekleri bülten ile TEFAS arasında tutarsız yazılıyor
export const normName = (s) => up(s).replace(/\(\s*TL\s*\)/g, " ").replace(/\(\s*HISSE SENEDI YOGUN(?: FON)?\s*\)/g, " ").replace(/\bA\. ?S\.?(?= )/g, "AS").replace(/\s+/g, " ").trim();
// sayfa altlığı liste ortasına giriyor
const clean = (t) => t.replace(/\s+/g, " ").replace(/(?:\d+ )?_{20,} MERKEZ .{0,260}?Faks:? ?\(212\) 334 56 00/g, " ").replace(/\s+/g, " ");

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (c) => c !== undefined && /[A-Z0-9]/.test(c);

/** Metindeki fon unvanları -> kodlar. Aynı yerden başlayan adlardan en uzunu alınır ("X FON" / "X FON SEPETI FONU"). */
export function matchNames(segment, funds) {
  const text = normName(segment), exact = up(segment), hits = [], ambiguous = [];
  const by = new Map();
  for (const f of funds) { const n = normName(f.name); if (n.length > 8) (by.get(n) ?? by.set(n, []).get(n)).push(f); }
  for (const [n, fs] of by)
    for (let i = text.indexOf(n); i >= 0; i = text.indexOf(n, i + 1))
      if (!word(text[i - 1]) && !word(text[i + n.length])) hits.push({ i, end: i + n.length, fs });
  hits.sort((a, b) => a.i - b.i || b.end - a.end);
  const codes = new Set();
  let end = -1, rest = "", at = 0;
  for (const h of hits) {
    if (h.i < end) continue;
    rest += text.slice(at, h.i) + "|"; at = end = h.end;
    // ekler atılınca adı aynı kalan fonlar: tam yazımı metinde geçen seçilir, seçilemezse hiçbiri (yanlış fonu işaretleme)
    const pick = h.fs.length === 1 ? h.fs : h.fs.filter((f) => new RegExp(`(?<![A-Z0-9])${esc(up(f.name))}(?![A-Z0-9])`).test(exact));
    if (pick.length === 1 || (pick.length && h.fs.length === pick.length)) pick.forEach((f) => codes.add(f.code)); else ambiguous.push(h.fs.map((f) => f.code).join("/"));
  }
  rest += text.slice(at);
  // listede olup TEFAS'ta bulunamayan unvanlar (log için)
  const unknown = [...rest.matchAll(/[A-Z0-9]+(?: [A-Z0-9]+)? PORTFOY [A-Z0-9 .()-]{4,120}?(?:FONU?|YOGUN)\b/g)].map((m) => m[0]);
  return { codes: [...codes], unknown, ambiguous };
}

const NEXT = /\s(?:[B-Z]\) |[A-H]\. [A-ZÇĞİÖŞÜ]{3}|\d{1,2}\. (?!Fon)[A-ZÇĞİÖŞÜ][a-zçğıöşü]|Kurul Karar Organı)/; // listenin bittiği yer
const listAfter = (t, i) => { const s = t.slice(i, i + 40000), m = s.match(NEXT); return m ? s.slice(0, m.index) : s; };
const isoDate = (s) => { const m = s?.match(/(\d{2})[./](\d{2})[./](\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const FIRM = /([A-ZÇĞİÖŞÜ][\p{L}\d]*(?: [A-ZÇĞİÖŞÜ][\p{L}\d]*){0,3}?) Portföy Yönetimi A\.? ?Ş/gu;
const firms = (s) => [...new Set([...s.matchAll(FIRM)].map((m) => up(m[1])))];
/** Şirketin fonları: bülten "A1 Portföy" yazıyor, TEFAS "A1 CAPİTAL PORTFÖY" */
export const fundsOf = (firm, funds) => funds.filter((f) => new RegExp(`^${esc(firm)} (?:[A-Z0-9]+ )?PORTFOY\\b`).test(up(f.name)));

export const bulletinDate = (text) => isoDate(clean(text).match(/BÜLTENİ\s+\d{4}\/\d+\s+(\d{2}\/\d{2}\/\d{4})/)?.[1]);

/**
 * @param {string} raw bülten metni
 * @param {{code: string, name: string, kind?: string}[]} funds bilinen bütün fonlar (pasifler dahil)
 * @returns {{date: string|null, events: {code: string, status: "tasfiye"|"kapali"|"acik", date: string|null, scope: "liste"|"sirket"|"talep"}[], unknown: string[], ambiguous: string[]}}
 */
export function parseBulletin(raw, funds) {
  const t = clean(raw), date = bulletinDate(raw), events = [], unknown = [], ambiguous = [];
  const add = (codes, status, scope, d = date) => { for (const code of codes) events.push({ code, status, date: d, scope }); };
  const list = (seg, status, scope, d) => { const m = matchNames(seg, funds); add(m.codes, status, scope, d); unknown.push(...m.unknown); ambiguous.push(...m.ambiguous); };

  // şirket bazında kapatma, aynı bültendeki tasfiye listesinden önce yazılır: listedeki fonda tasfiye üste çıkar
  for (const m of t.matchAll(/kurucusu olduğu[^;]{0,200}tüm yatırım fonlarının[^;]{0,80}işleme kapatılmasına/g))
    for (const firm of firms(t.slice(Math.max(0, m.index - 700), m.index))) add(fundsOf(firm, funds).filter((f) => !f.kind || f.kind === "YAT").map((f) => f.code), "kapali", "sirket");
  for (const m of t.matchAll(/([A-ZÇĞİÖŞÜ][\p{L}\d]*(?: [A-ZÇĞİÖŞÜ][\p{L}\d]*)?) Portföy Yönetimi A\.? ?Ş(?:(?!Portföy Yönetimi)[^]){0,420}kurucusu olduğu(?:(?!Portföy Yönetimi)[^]){0,160}dışındaki yatırım fonları(?:(?!Portföy Yönetimi)[^]){0,160}tasfiyesi için/gu))
    add(fundsOf(up(m[1]), funds).map((f) => f.code), "tasfiye", "sirket");
  for (const m of t.matchAll(/tasfiye ettirilmesine(?= [A-ZÇĞİÖŞÜ\d]+ (?:[A-ZÇĞİÖŞÜ\d]+ )?PORTFÖY)|tasfiye ettirilmesine karar verildiği duyurulan fonlar listesi[^.]{0,80}güncellenmiştir\./g))
    list(listAfter(t, m.index + m[0].length), "tasfiye", "liste");
  for (const m of t.matchAll(/tasfiye edilme(?:si|leri)ne izin verilmesi taleb?p?[^.]{0,40}karşılanmıştır\. ?Fon(?:un|ların) [ÜU]nvanı/g))
    list(listAfter(t, m.index + m[0].length), "tasfiye", "talep");
  for (const m of t.matchAll(/alım ve(?:\/veya)? satım(?: yönlü)? işlem(?:lerin)?e açılabilmesine karar verilmiştir\./g)) {
    const seg = listAfter(t, m.index + m[0].length), before = t.slice(Math.max(0, m.index - 260), m.index);
    const d = isoDate([...before.matchAll(/(\d{2}\/\d{2}\/\d{4}) tarihinde/g)].pop()?.[1]) ?? date;
    const codes = new Set(funds.map((f) => f.code)), rows = [...seg.matchAll(/(?:^|\s)\d{1,3} ([A-Z0-9]{3}) (?=[A-ZÇĞİÖŞÜ])/g)].map((x) => x[1]);
    if (rows.length) { add(rows.filter((c) => codes.has(c)), "acik", "liste", d); unknown.push(...rows.filter((c) => !codes.has(c))); } else list(seg, "acik", "liste", d);
  }
  return { date, events, unknown, ambiguous };
}

const RANK = { tasfiye: 2, kapali: 1, acik: 0 };
/** Aynı bültende bir fon için birden çok karar: en ağırı kalır */
export function collapse(events) {
  const out = new Map();
  for (const e of events) { const o = out.get(e.code); if (!o || RANK[e.status] > RANK[o.status]) out.set(e.code, e); }
  return [...out.values()];
}

// SPK Kurul Bülteni taraması: node scripts/kap-bulletin.mjs
//
// SPK'nın kendi kararıyla (PYŞ'nin kendi duyurusu değil) tasfiyeye çıkardığı, alım satıma kapattığı ve yeniden açtığı fonlar KAP'ın
// fon bazlı bildirim akışında (holdings.mjs'nin taradığı funds/byCriteria) hiç görünmüyor — canlı KAP API'sine karşı
// doğrulandı: 17.09.2026'da (Kurul Bülteni 2026/60+61) tasfiyeye alınan fonların hiçbirinde "tasfiye" geçen tek bildirim yok.
// Karar SPK'nın kendi Kurul Bülteni'nde (spk.gov.tr) PDF olarak yayımlanıyor. Metin scripts/spk-status.mjs'de okunur; sonuç
// fund_status tablosuna, tasfiyeler ayrıca kap_notif'e (fon sayfasındaki bildirimler ve aktif/pasif tespiti) yazılır.
import pg from "pg";
import { applySchema, bumpVersion, POOL_OPTS } from "./schema.mjs";
import { collapse, parseBulletin, PARSER_VERSION } from "./spk-status.mjs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const HDR = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/146.0 Safari/537.36" };
const squash = (s) => s.replace(/\s+/g, " ").trim();

async function pdfText(buf) {
  const doc = await getDocument({ data: new Uint8Array(buf), useSystemFonts: true, verbosity: 0 }).promise;
  let out = "";
  for (let p = 1; p <= doc.numPages; p++) out += " " + (await (await doc.getPage(p)).getTextContent()).items.map((it) => it.str).join(" ");
  return squash(out);
}

const get = async (url) => {
  const r = await fetch(url, { headers: HDR });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
};

async function main() {
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? "postgres://tefas:tefas@localhost/tefas", ...POOL_OPTS });
  await applySchema(db);

  // bülten listesi yıl başına ayrı sayfa; ocakta önceki yılın son bültenleri de taranır
  const now = new Date(), years = now.getMonth() === 0 ? [now.getFullYear(), now.getFullYear() - 1] : [now.getFullYear()];
  const found = new Map();
  for (const year of years) {
    const html = await (await get(`https://spk.gov.tr/spk-bultenleri/${year}-yili-spk-bultenleri`)).text();
    for (const m of html.matchAll(/href="(https:\/\/spk\.gov\.tr\/data\/[^"]+\/(\d{4}-\d+)\.pdf)"/g)) found.set(m[2], m[1]);
  }
  if (!found.size) { console.log("bülten listesi okunamadı ya da boş"); await db.end(); return; }
  // sayfa yalnız son ~30 bülteni listeliyor: daha önce karar bulunmuş eski bültenlerin adresi kap_notif'te
  const { rows: old } = await db.query("SELECT DISTINCT url FROM kap_notif WHERE url LIKE 'https://spk.gov.tr/data/%'");
  for (const { url } of old) { const no = url.match(/(\d{4}-\d+)\.pdf$/)?.[1]; if (no && !found.has(no)) found.set(no, url); }

  const seq = (no) => { const [y, n] = no.split("-").map(Number); return y * 1000 + n; };
  const bulletins = [...found].map(([no, url]) => ({ no, url })).sort((a, b) => seq(a.no) - seq(b.no));
  const { rows: scanned } = await db.query("SELECT no FROM spk_bulten_scanned WHERE v >= $1 AND published IS NOT NULL", [PARSER_VERSION]);
  const done = new Set(scanned.map((r) => r.no));
  // son 2 bülten her seferinde yeniden taranır (yayınlandıktan sonra bir süre güncellenebiliyor, örn. "listesi güncellenmiştir")
  const todo = bulletins.filter((b, i) => !done.has(b.no) || i >= bulletins.length - 2);

  const { rows: funds } = await db.query("SELECT DISTINCT ON (code) code, name, kind FROM info ORDER BY code, date DESC");

  for (const b of todo) {
    const text = await pdfText(Buffer.from(await (await get(b.url)).arrayBuffer()));
    const { date, events, unknown, ambiguous } = parseBulletin(text, funds);
    if (!date) { console.log(`bülten ${b.no}: tarihi okunamadı, atlandı: ${b.url}`); continue; } // işaretlenmez, sonra yine denenir
    const now = collapse(events), liq = now.filter((e) => e.status === "tasfiye");
    if (unknown.length) console.log(`bülten ${b.no}: TEFAS'ta bulunamayan unvanlar: ${unknown.join("; ")}`);
    if (ambiguous.length) console.log(`bülten ${b.no}: aynı adlı fonlar, işlenmedi: ${ambiguous.join("; ")}`);
    const c = await db.connect();
    try {
      await c.query("BEGIN");
      if (now.length) {
        // yeniden okumada önceki satırlar bütünüyle değişir; hiç karar okunamadıysa eldekiler korunur
        await c.query("DELETE FROM fund_status WHERE bulten = $1", [b.no]);
        await c.query("INSERT INTO fund_status (code, status, date, scope, bulten, url) SELECT *, $5, $6 FROM unnest($1::text[], $2::text[], $3::date[], $4::text[])",
          [now.map((e) => e.code), now.map((e) => e.status), now.map((e) => e.date), now.map((e) => e.scope), b.no, b.url]);
      }
      if (liq.length) {
        const base = -(parseInt(b.no.replace("-", ""), 10) * 1000), name = new Map(funds.map((f) => [f.code, f.name]));
        await c.query("DELETE FROM kap_notif WHERE disclosure_index BETWEEN $1 AND $2 AND subject = 'Fon Tasfiye Duyurusu'", [base - 999, base]);
        await c.query(
          "INSERT INTO kap_notif (disclosure_index, code, published, subject, name, url) SELECT i, code, $3, 'Fon Tasfiye Duyurusu', name, $5 FROM unnest($1::int[], $2::text[], $4::text[]) AS x(i, code, name)",
          [liq.map((_, i) => base - i), liq.map((e) => e.code), `${date}T18:00:00+03:00`, liq.map((e) => name.get(e.code)), b.url]);
      }
      await c.query("INSERT INTO spk_bulten_scanned (no, v, published, url) VALUES ($1, $2, $3, $4) ON CONFLICT (no) DO UPDATE SET v = EXCLUDED.v, published = EXCLUDED.published, url = EXCLUDED.url",
        [b.no, PARSER_VERSION, date, b.url]);
      await c.query("COMMIT");
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
    const n = (s) => now.filter((e) => e.status === s).length;
    if (now.length) console.log(`bülten ${b.no}: ${n("tasfiye")} tasfiye, ${n("kapali")} kapatma, ${n("acik")} açılma`);
  }
  await bumpVersion(db);
  await db.end();
}
await main();

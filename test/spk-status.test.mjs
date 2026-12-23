// SPK Kurul Bülteni kararları: gerçek bülten metninden alınmış parçalar (test/fixtures/spk-bulten.json)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collapse, fundsOf, matchNames, normName, parseBulletin } from "../scripts/spk-status.mjs";
import { currentStatus } from "../src/lib/fundStatus.ts";

const T = JSON.parse(readFileSync(new URL("./fixtures/spk-bulten.json", import.meta.url), "utf8"));
const F = [
  ["BPZ", "BULLS PORTFÖY PARA PİYASASI (TL) FONU"], ["BBN", "BULLS PORTFÖY BANKACILIK SEKTÖRÜ DIŞI ŞİRKETLER HİSSE SENEDİ SERBEST FON (HİSSE SENEDİ YOĞUN FON)"],
  ["BLT", "BULLS PORTFÖY ALTIN FONU"], ["TLY", "TERA PORTFÖY BİRİNCİ SERBEST FON"], ["TMM", "TERA PORTFÖY ALTIN FONU"], ["PUK", "PUSULA PORTFÖY DEĞİŞKEN FON"],
  ["KSA", "HEDEF PORTFÖY KISA VADELİ SERBEST (TL) FON"], ["HKH", "HEDEF PORTFÖY ALTIN FONU"], ["DGF", "A1 CAPİTAL PORTFÖY DEĞİŞKEN FON"],
  ["OGC", "TERA PORTFÖY YÖNETİMİ A.Ş. BİRİNCİ GAYRİMENKUL YATIRIM FONU", "GYF"], ["SDA", "AK PORTFÖY 2026 SERBEST (DÖVİZ) FON"], ["AAA", "AK PORTFÖY PARA PİYASASI (TL) FONU"],
].map(([code, name, kind = "YAT"]) => ({ code, name, kind }));
const read = (no) => Object.fromEntries(collapse(parseBulletin(T[no], F).events).map((e) => [e.code, `${e.status} ${e.date} ${e.scope}`]));

test("2026/60: listedekiler tasfiye, aynı şirketlerin öbür yatırım fonları kapalı", () => {
  const r = read("2026-60");
  for (const c of ["BPZ", "BBN", "TLY", "KSA"]) assert.equal(r[c], "tasfiye 2026-09-17 liste", c); // KSA: bültende "(TL)" yok
  for (const c of ["BLT", "TMM", "PUK", "HKH", "DGF"]) assert.equal(r[c], "kapali 2026-09-17 sirket", c); // DGF: bültende "A1 Portföy"
  for (const c of ["OGC", "SDA", "AAA"]) assert.equal(r[c], undefined, c);
  assert.deepEqual(parseBulletin(T["2026-60"], F).unknown, ["BULLS PORTFOY BIRINCI HISSE SENEDI SERBEST FON", "HEDEF PORTFOY IKINCI PARA PIYASASI FON"]);
});

test("2026/71: eski karara atıf yeni karar sayılmaz", () => assert.deepEqual(read("2026-71"), {}));

test("2026/75: Tera ve Pusula'nın öbür bütün fonları (gayrimenkul dahil) tasfiye", () => {
  const r = read("2026-75");
  assert.deepEqual(Object.keys(r).sort(), ["OGC", "PUK", "TLY", "TMM"]);
  assert.equal(r.PUK, "tasfiye 2026-10-26 sirket");
});

test("2026/86: yeniden açılanlar kodla ve açılış günüyle okunur", () => assert.deepEqual(read("2026-86"), { BLT: "acik 2026-11-30 liste", DGF: "acik 2026-11-30 liste" }));

test("2026/92: kurucunun talebiyle tasfiye izni", () => assert.deepEqual(read("2026-92"), { SDA: "tasfiye 2026-12-22 talep" }));

test("matchNames: kısa ad uzun adın içinde sayılmaz, aynı adlı fonlardan tam yazılan seçilir", () => {
  const two = [{ code: "X1", name: "ALFA PORTFÖY FON" }, { code: "X2", name: "ALFA PORTFÖY FON SEPETİ FONU" }];
  assert.deepEqual(matchNames("1 Alfa Portföy Fon Sepeti Fonu 2", two).codes, ["X2"]);
  const same = [{ code: "Y1", name: "ALFA PORTFÖY SERBEST FON" }, { code: "Y2", name: "ALFA PORTFÖY SERBEST (TL) FON" }];
  assert.deepEqual(matchNames("ALFA PORTFÖY SERBEST (TL) FON", same).codes, ["Y2"]);
  assert.equal(normName("İş Portföy (TL) Fonu"), "IS PORTFOY FONU");
  assert.deepEqual(fundsOf("ATLAS", [{ code: "Z", name: "HEDEF PORTFÖY ATLAS FON" }]), []);
});

test("currentStatus: en yeni karar geçerli, yinelenen tasfiyede ilk gün kalır", () => {
  const e = (code, status, date) => ({ code, status, date, scope: "liste", bulletin: null, url: null });
  const m = currentStatus([e("A", "acik", "2026-11-30"), e("A", "kapali", "2026-09-17"), e("B", "tasfiye", "2026-10-26"), e("B", "tasfiye", "2026-09-17"), e("B", "kapali", "2026-09-17")]);
  assert.equal(m.get("A").status, "acik");
  assert.deepEqual([m.get("B").status, m.get("B").since], ["tasfiye", "2026-09-17"]);
});

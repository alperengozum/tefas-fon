CREATE TABLE IF NOT EXISTS info (
  kind text NOT NULL, code text NOT NULL, name text, date date NOT NULL,
  price double precision, shares double precision, investors int, size double precision,
  PRIMARY KEY (code, date)
);
CREATE INDEX IF NOT EXISTS info_date ON info (date);
CREATE INDEX IF NOT EXISTS info_kind_date ON info (kind, date);
-- varlık dağılımı: son iş günü snapshot'ı, {alan: yüzde}
CREATE TABLE IF NOT EXISTS alloc (code text PRIMARY KEY, date date NOT NULL, data jsonb NOT NULL);
-- fon hisse portföyü (KAP Portföy Dağılım Raporu, PDF'ten): son rapor, hisse başına net ağırlık (fon toplam değerine %)
CREATE TABLE IF NOT EXISTS holdings (
  code text NOT NULL, ticker text NOT NULL, weight double precision NOT NULL,
  PRIMARY KEY (code, ticker)
);
CREATE INDEX IF NOT EXISTS holdings_ticker ON holdings (ticker);
CREATE TABLE IF NOT EXISTS holdings_meta (code text PRIMARY KEY, disclosure_index int NOT NULL, report text, published date);
-- KAP keşfi (artımlı): taranan günler ve bulunan Portföy Dağılım Raporu bildirimleri
CREATE TABLE IF NOT EXISTS kap_scanned (day date PRIMARY KEY);
CREATE TABLE IF NOT EXISTS kap_pdr (disclosure_index int PRIMARY KEY, code text NOT NULL, published date, rule text, title text);
CREATE INDEX IF NOT EXISTS kap_pdr_code ON kap_pdr (code, disclosure_index DESC);
-- note: rapor okunamadıysa nedeni ('muaf' nitelikli fon, 'okunamadi'); v: ayrıştırıcı sürümü (artınca yeniden işlenir)
ALTER TABLE holdings_meta ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE holdings_meta ADD COLUMN IF NOT EXISTS v int NOT NULL DEFAULT 1;
-- fon başına yıllık volatilite (%); ingest sonunda bir kez hesaplanır (listeleme sorgusunda her istekte hesaplamak ~650ms sürüyordu)
CREATE TABLE IF NOT EXISTS fund_vol (code text PRIMARY KEY, vol double precision NOT NULL, updated date NOT NULL);
-- KAP bildirimleri (tüm türler, PDR dahil): fon detayında/haberlerde gösterilir, PDR'yle aynı günlük tarama akışında toplanır;
-- "Fon Tasfiye Duyurusu" bunun içinden filtrelenip aktif/pasif tespitine de katılıyor (bkz. src/lib/db.ts)
CREATE TABLE IF NOT EXISTS kap_notif (disclosure_index int PRIMARY KEY, code text NOT NULL, published timestamptz NOT NULL, subject text NOT NULL, name text);
CREATE INDEX IF NOT EXISTS kap_notif_code ON kap_notif (code, published DESC);
CREATE INDEX IF NOT EXISTS kap_notif_published ON kap_notif (published DESC);
-- kap_scanned'dan ayrı: hangi günler kap_notif için tarandı (kap_notif sonradan eklendiği için kap_scanned'a düşmüş eski
-- günlerin bir kereliğine yeniden çekilip geriye dönük dolmasını sağlar)
CREATE TABLE IF NOT EXISTS kap_notif_scanned (day date PRIMARY KEY);
-- benchmark günlük kapanışları (Yahoo Finance): BIST100 (puan), USD (USD/TRY), ALTIN (gram altın TL)
CREATE TABLE IF NOT EXISTS bench (sym text NOT NULL, date date NOT NULL, price double precision NOT NULL, PRIMARY KEY (sym, date));
-- SPK Kurul Bülteni taraması (kap-bulletin.mjs): SPK'nın kendi kararıyla toplu tasfiyeye çıkardığı fonlar PYŞ'nin
-- KAP bildirimi olarak hiç yayımlanmıyor, bu yüzden ayrı olarak spk.gov.tr'deki haftalık bültenlerden taranıyor
CREATE TABLE IF NOT EXISTS spk_bulten_scanned (no text PRIMARY KEY);
-- KAP'ta olmayan bildirimin kaynağı (SPK bülteni PDF'i); boşsa link KAP'taki bildirim sayfası
ALTER TABLE kap_notif ADD COLUMN IF NOT EXISTS url text;
-- KAP raporunun dönem sonundaki (hisse ağırlıklarıyla aynı gün) TEFAS varlık dağılımı; yeni rapor gelince sıfırlanır
ALTER TABLE holdings_meta ADD COLUMN IF NOT EXISTS alloc jsonb;
ALTER TABLE holdings_meta ADD COLUMN IF NOT EXISTS alloc_date date;
-- stopaj bekçisi (scripts/stopaj-watch.mjs): taranan Resmi Gazete günleri ve bulunan GVK geçici 67 (fon stopajı) kararları;
-- status: bekliyor (kaynaklarda henüz yeni dönem yok) / uygulandi / etkisiz (30 gün içinde kaynaklarda değişiklik çıkmadı)
CREATE TABLE IF NOT EXISTS rg_scanned (day date PRIMARY KEY);
CREATE TABLE IF NOT EXISTS stopaj_karar (karar text PRIMARY KEY, day date NOT NULL, title text NOT NULL, url text, status text NOT NULL DEFAULT 'bekliyor');
-- kaynaklardan (scripts/stopaj-sources.mjs) otomatik eklenen stopaj dönemleri; src/lib/stopaj-rules.mjs tablosuyla birleştirilir
CREATE TABLE IF NOT EXISTS stopaj_rule (
  "from" date PRIMARY KEY, a double precision NOT NULL, b double precision NOT NULL, serbest_hy double precision NOT NULL DEFAULT 0,
  source text NOT NULL, added timestamptz NOT NULL DEFAULT now()
);
-- son 1 yılın en büyük düşüşü (%, ≤ 0): zirveden dibe; volatiliteyle aynı geçişte hesaplanır
ALTER TABLE fund_vol ADD COLUMN IF NOT EXISTS mdd double precision;
-- hisse portföyü geçmişi: her KAP raporu dönemi (period: dönem sonu günü) için hisse ağırlıkları; holdings son raporun kopyası.
-- Fon detayı ve hisse sayfası son iki raporu karşılaştırır (scripts/holdings.mjs yazar; 'gecmis' komutu bir önceki raporu doldurur)
CREATE TABLE IF NOT EXISTS holdings_hist (code text NOT NULL, period date NOT NULL, report text NOT NULL, ticker text NOT NULL, weight double precision NOT NULL, PRIMARY KEY (code, period, ticker));
CREATE INDEX IF NOT EXISTS holdings_hist_ticker ON holdings_hist (ticker);
-- Veri sürümü: crawler script'leri yazımı bitirince damgalar, web süreci değişince bellek önbelleğini boşaltır (src/lib/db.ts)
CREATE TABLE IF NOT EXISTS data_version (id int PRIMARY KEY, at timestamptz NOT NULL);
-- SPK Kurul Bülteni'nden okunan fon durumu kararları (scripts/spk-status.mjs): tasfiye / kapali (alım satıma) / acik (yeniden açıldı).
-- Bir fonun birden çok kararı olabilir; geçerli olan en yenisi (src/lib/fundStatus.ts)
CREATE TABLE IF NOT EXISTS fund_status (
  code text NOT NULL, bulten text NOT NULL, status text NOT NULL, date date NOT NULL, scope text NOT NULL, url text NOT NULL,
  PRIMARY KEY (code, bulten)
);
-- v: ayrıştırıcı sürümü (artınca bülten yeniden okunur); published/url: "bilgi hangi bültene kadar" sorusu için
ALTER TABLE spk_bulten_scanned ADD COLUMN IF NOT EXISTS v int NOT NULL DEFAULT 1;
ALTER TABLE spk_bulten_scanned ADD COLUMN IF NOT EXISTS published date;
ALTER TABLE spk_bulten_scanned ADD COLUMN IF NOT EXISTS url text;

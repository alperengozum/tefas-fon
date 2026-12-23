// Fonun işlem durumu: SPK Kurul Bülteni kararları (fund_status) + kurucunun KAP tasfiye duyurusu. Saf; veriyi db.ts getirir.
export type StatusKey = "tasfiye" | "kapali" | "acik";
export type StatusEvent = { code: string; status: StatusKey; date: string; scope: string; bulletin: string | null; url: string | null };
export type FundStatus = Omit<StatusEvent, "date"> & { since: string };
export const STATUS_KEYS: StatusKey[] = ["tasfiye", "kapali", "acik"];
const RANK: Record<StatusKey, number> = { acik: 0, kapali: 1, tasfiye: 2 };

/** Fon başına geçerli durum: en yeni karar (aynı gün en ağırı). since: o durumun kesintisiz ilk günü (tasfiye kararı sonra yinelense de ilki) */
export function currentStatus(events: StatusEvent[]): Map<string, FundStatus> {
  const out = new Map<string, FundStatus>();
  for (const { date, ...e } of [...events].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : RANK[a.status] - RANK[b.status])))
    if (out.get(e.code)?.status !== e.status) out.set(e.code, { ...e, since: date });
  return out;
}

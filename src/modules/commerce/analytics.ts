import type { z } from "zod";
import {
  NotFoundError,
  TooManyRequestsError,
} from "../../shared/errors/http.js";
import type { Store } from "../identity/store.js";
import type { event, period } from "./schema.js";
const today = "(now() AT TIME ZONE 'UTC')::date";
// A closed vocabulary prevents retaining arbitrary free text or unknown identifiers.
const vocabulary = new Set(
  "freno frenos pinza pinzas bomba bombas pastilla pastillas disco discos cadena cadenas escape escapes casco cascos guantes aceite aceites filtro filtros moto motos motocicleta motocicletas motor motores llanta llantas bujia bujias bateria baterias suspension lubricante lubricantes repuestos accesorios transmision embrague espejo espejos manillar candado candados mochila maleta maletas alforjas chaqueta botas neumaticos delantero trasero delanteras traseras delantero trasera electrica electricas deportiva deportivas scooter enduro urbana turismo mantenimiento cambio limpieza de para".split(
    " ",
  ),
);
export async function recordDemand(store: Store, raw: string) {
  if (!/^[a-záéíóúüñ ]{3,48}$/i.test(raw)) return;
  const term = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/ +/g, " ");
  const words = term.split(" ");
  if (words.length > 4 || !words.every((w) => vocabulary.has(w))) return;
  await store.atomic(async (tx) => {
    await tx.rows("SELECT pg_advisory_xact_lock(2026122307)");
    await tx.rows(
      `INSERT INTO search_demand(day,term) SELECT ${today},$1 WHERE EXISTS(SELECT FROM search_demand WHERE day=${today} AND term=$1)
 OR (SELECT count(*) FROM search_demand WHERE day=${today})<500
 ON CONFLICT(day,term) DO UPDATE SET total=search_demand.total+1,last_seen=now() RETURNING term`,
      term,
    );
  });
}
export async function track(store: Store, e: z.infer<typeof event>) {
  return store.atomic(async (tx) => {
    const click = e.type === "WHATSAPP_CLICK";
    if (
      click &&
      !(await tx.one(
        "SELECT id FROM business_settings WHERE singleton AND whatsapp IS NOT NULL",
      ))
    )
      throw new NotFoundError();
    if (
      e.productId &&
      !(await tx.one(
        "SELECT id FROM visible_products WHERE id=$1",
        e.productId,
      ))
    )
      throw new NotFoundError();
    if (
      e.motorcycleId &&
      !(await tx.one(
        "SELECT id FROM visible_motorcycles WHERE id=$1 AND (NOT $2::boolean OR availability='AVAILABLE')",
        e.motorcycleId,
        click,
      ))
    )
      throw new NotFoundError();
    if (
      e.entryId &&
      !(await tx.one(
        "SELECT id FROM visible_workshop WHERE id=$1 AND kind=$2",
        e.entryId,
        e.type === "BANNER_CLICK" ? "banner" : "service",
      ))
    )
      throw new NotFoundError();
    // Limit the number of unique public events per UTC day, even across processes.
    const inserted = await tx.one(
      "INSERT INTO commercial_dedup VALUES($1,now()+interval '24 hours') ON CONFLICT(event_id) DO UPDATE SET expires_at=excluded.expires_at WHERE commercial_dedup.expires_at<=now() RETURNING event_id",
      e.eventId,
    );
    if (!inserted) return { recorded: false };
    if (
      !(await tx.one(
        `INSERT INTO commercial_quota VALUES(${today},1) ON CONFLICT(day) DO UPDATE SET total=commercial_quota.total+1 WHERE commercial_quota.total<100000 RETURNING total`,
      ))
    )
      throw new TooManyRequestsError();
    await tx.rows(
      `INSERT INTO commercial_daily(day,event_type,origin,product_id,motorcycle_id,entry_id) VALUES(${today},$1,$2,$3,$4,$5)
 ON CONFLICT(day,event_type,origin,product_id,motorcycle_id,entry_id) DO UPDATE SET total=commercial_daily.total+1 RETURNING total`,
      e.type,
      e.origin,
      e.productId ?? null,
      e.motorcycleId ?? null,
      e.entryId ?? null,
    );
    return { recorded: true };
  });
}
export async function report(
  tx: Store,
  q: z.infer<typeof period>,
  demand: boolean,
) {
  const args = [q.days, q.pageSize, (q.page - 1) * q.pageSize];
  const rollup = `coalesce(sum(total) FILTER(WHERE day>${today}-$1::int),0)::bigint::text AS current,coalesce(sum(total) FILTER(WHERE day<=${today}-$1::int),0)::bigint::text AS previous`;
  const window = `day>${today}-2*$1::int AND day<=${today}`;
  if (demand)
    return {
      ...q,
      items: await tx.rows(
        `SELECT term,${rollup},max(last_seen) AS "lastSeen" FROM search_demand WHERE ${window} GROUP BY term ORDER BY sum(total) FILTER(WHERE day>${today}-$1::int) DESC NULLS LAST,term LIMIT $2 OFFSET $3`,
        ...args,
      ),
    };
  const totals = await tx.rows(
    `SELECT event_type AS type,${rollup} FROM commercial_daily WHERE ${window} GROUP BY event_type ORDER BY event_type`,
    q.days,
  );
  const top = await tx.rows(
    `WITH counts AS(SELECT event_type AS type,coalesce(product_id,motorcycle_id,entry_id) AS id,${rollup} FROM commercial_daily
 WHERE ${window} AND event_type IN ('PRODUCT_VIEW','MOTORCYCLE_VIEW','SERVICE_VIEW') GROUP BY 1,2),
 ranked AS(SELECT *,row_number() OVER(PARTITION BY type ORDER BY current::bigint DESC,id) AS rank FROM counts)
 SELECT type,id,current,previous FROM ranked WHERE rank>$3::int AND rank<=$3::int+$2::int ORDER BY type,rank`,
    ...args,
  );
  const promotions = await tx.rows(
    `SELECT id,name,ends_at AS "endsAt",ends_at<=now()+interval '7 days' AS "expiringSoon" FROM active_promotions ORDER BY ends_at,id LIMIT $1 OFFSET $2`,
    q.pageSize,
    args[2],
  );
  return { ...q, totals, top, promotions };
}

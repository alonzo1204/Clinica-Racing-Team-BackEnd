import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import { NotFoundError } from "../../shared/errors/http.js";
import type { Store } from "../identity/store.js";
import { slug } from "../workshop/schema.js";
import { commands, execute, report } from "./service.js";
const params = z.strictObject({ id: z.uuid() });
export function csvCell(value: unknown) {
  let s = String(value ?? "").replace(/[\r\n\t]+/g, " ");
  if (/^\s*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function adminClosing(
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router(),
    root = "/raffles/:id/closing",
    guard = permit("winner.manage");
  for (const key of Object.keys(commands) as Array<keyof typeof commands>) {
    r.post(
      root + "/" + key,
      label,
      guard,
      validate(z.object({ params, body: commands[key] })),
      async (_, res) => {
        success(
          res,
          await execute(
            store,
            res.locals.actor,
            res.locals.requestId,
            res.locals.input.params.id,
            key,
            res.locals.input.body,
          ),
        );
      },
    );
  }
  for (const csv of [true, false]) {
    r.get(
      root + (csv ? "/results.csv" : ""),
      label,
      guard,
      validate(z.object({ params })),
      async (_, res) => {
        res.setHeader("Cache-Control", "no-store");
        const data = await report(store, res.locals.input.params.id);
        if (csv) {
          res
            .attachment("results.csv")
            .type("text/csv")
            .send(
              [
                "id,prize,algorithm,date,ticket",
                ...data.results.map((x) =>
                  [x.id, x.prize_id, x.algorithm, x.created_at, x.code]
                    .map(csvCell)
                    .join(","),
                ),
              ].join("\r\n"),
            );
        } else success(res, data);
      },
    );
  }
  return r;
}
export function publicResults(store: Store, label: RequestHandler) {
  const r = Router();
  r.get(
    "/raffles/:slug/results",
    label,
    validate(z.object({ params: z.strictObject({ slug }) })),
    async (_, res) => {
      const rows = await store.rows(
        `SELECT p.position AS prize,t.code AS ticket,r.created_at AS "drawnAt" FROM raffle_events e JOIN raffle_results r ON e.id=r.event_id JOIN raffle_prizes p ON p.id=r.prize_id JOIN raffle_tickets t ON t.id=r.ticket_id
WHERE e.slug=$1 AND e.state='COMPLETED' AND e.published AND e.archived_at IS NULL ORDER BY p.position,p.id`,
        res.locals.input.params.slug,
      );
      if (!rows.length) throw new NotFoundError();
      success(res, { items: rows });
    },
  );
  return r;
}

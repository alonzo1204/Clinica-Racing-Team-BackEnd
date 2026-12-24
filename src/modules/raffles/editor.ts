import { createHash } from "node:crypto";
import { UniqueConstraintError } from "sequelize";
import { ConflictError, ValidationError } from "../../shared/errors/http.js";
import {
  AuditService,
  type Trace as AuditTrace,
} from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { MediaService } from "../media/media.service.js";
import { slug } from "../workshop/schema.js";
import {
  criticalKeys,
  event,
  eventBase,
  prize,
  prizeBase,
  terms,
  type EventData,
  type PrizeData,
} from "./schema.js";
import {
  clock,
  eventById,
  prizes,
  single,
  termsRows,
  type EventRow,
} from "./repository.js";
import { transition, type Command } from "./lifecycle.js";
type Data = Record<string, unknown>;
type Operation =
  | "create"
  | "update"
  | Command
  | "addPrize"
  | "editPrize"
  | "archivePrize"
  | "addTerms"
  | "publishTerms";
type Table = "raffle_events" | "raffle_prizes";
// Only internal column maps are passed to save.
async function save(tx: Store, table: Table, data: Data, id?: string) {
  const keys = Object.keys(data),
    params = keys.map((_, i) => "$" + (i + 1));
  const statement = id
    ? `UPDATE ${table} SET ${keys.map((k, i) => k + "=" + params[i]).join(",")},version=version+1,updated_at=clock_timestamp() WHERE id=$${keys.length + 1}`
    : `INSERT INTO ${table}(${keys.join(",")}) VALUES(${params.join(",")})`;
  const row = await tx.one<{ id: string }>(
    statement + " RETURNING id",
    ...Object.values(data),
    ...(id ? [id] : []),
  );
  return row!.id;
}
async function replaceImages(
  tx: Store,
  kind: "event" | "prize",
  id: string,
  images: EventData["images"],
) {
  await MediaService.lockPublic(
    tx,
    images.map((i) => i.mediaId),
    [kind === "event" ? "raffle" : "prize"],
  );
  const table = "raffle_" + kind + "_images";
  await tx.rows(
    "DELETE FROM " + table + " WHERE owner_id=$1 RETURNING media_id",
    id,
  );
  await tx.rows(
    `INSERT INTO ${table}(owner_id,media_id,position,slot,alt)
 SELECT $1,(x->>'mediaId')::uuid,n-1,x->>'slot',x->>'alt' FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY a(x,n) RETURNING media_id`,
    id,
    JSON.stringify(images),
  );
}
function select(row: object | undefined, shape: object) {
  return Object.fromEntries(
    Object.entries(row ?? {}).filter(([k]) => Object.hasOwn(shape, k)),
  );
}
function config(e: EventData) {
  return {
    unit_price: e.unitPrice,
    currency: e.currency,
    capacity: e.capacity,
    publish_at: e.publishAt,
    opens_at: e.opensAt,
    closes_at: e.closesAt,
    draw_at: e.drawAt,
    time_zone: e.timeZone,
    ticket_mode: e.ticketMode,
    number_from: e.numberFrom,
    number_to: e.numberTo,
    ticket_width: e.ticketWidth ?? null,
    block_size: e.blockSize,
    refill_threshold: e.refillThreshold,
    winner_mode: e.winnerMode,
  };
}
async function writeEvent(tx: Store, changes: Data, old?: EventRow) {
  if (
    old &&
    (old.state === "CANCELLED" ||
      ((old.published || old.state !== "DRAFT") &&
        criticalKeys.some((k) => Object.hasOwn(changes, k))))
  )
    throw new ConflictError();
  const parsed = event.safeParse({
    ...select(old, eventBase.shape),
    ...changes,
  });
  if (!parsed.success) throw new ValidationError();
  const e = parsed.data;
  const key = slug.safeParse(e.slug ?? e.name);
  if (!key.success) throw new ValidationError();
  if (old?.published && !e.images.some((i) => i.slot === "primary"))
    throw new ConflictError();
  const data = {
    name: e.name,
    summary: e.summary,
    description: e.description,
    seo: JSON.stringify(e.seo),
    featured: e.featured,
    stream_url: e.streamUrl,
    last_action: null,
    ...(!old ? { code: e.code, slug: key.data } : {}),
    ...(!old || (!old.published && old.state === "DRAFT") ? config(e) : {}),
  };
  const id = await save(tx, "raffle_events", data, old?.id);
  if (changes.images) await replaceImages(tx, "event", id, e.images);
  return id;
}
function prizeData(p: PrizeData) {
  return {
    name: p.name,
    description: p.description,
    delivery_conditions: p.deliveryConditions,
    position: p.position,
    reference_value: p.referenceValue,
    currency: p.currency,
  };
}
type Trace = { actor: string; requestId: string };
async function writePrize(
  tx: Store,
  trace: Trace,
  parent: EventRow,
  body: Data,
  archive: boolean,
  id?: string,
) {
  const { version, ...changes } = body;
  const before = id
    ? (await prizes(tx, parent.id, single, true, id))[0]
    : undefined;
  if (before && (before.version !== version || !before.active))
    throw new ConflictError();
  const parsed = prize.safeParse({
    ...select(before, prizeBase.shape),
    ...changes,
  });
  if (!parsed.success) throw new ValidationError();
  const data = archive
    ? { archived_at: clock.now() }
    : { event_id: parent.id, ...prizeData(parsed.data) };
  const saved = await save(tx, "raffle_prizes", data, id);
  if (changes.images)
    await replaceImages(tx, "prize", saved, parsed.data.images);
  const [after] = await prizes(tx, parent.id, single, true, saved);
  await AuditService.record(tx, trace, {
    resource: "raffle_prize",
    id: saved,
    action: archive
      ? "raffle_prize.archived"
      : id
        ? "raffle_prize.updated"
        : "raffle_prize.created",
    before,
    after,
    fields: Object.keys(changes),
  });
  return after!;
}
async function writeTerms(
  tx: Store,
  trace: Trace,
  parent: EventRow,
  body: Data,
  id?: string,
) {
  const before = id
    ? (await termsRows(tx, parent.id, single, id))[0]
    : undefined;
  if (before) {
    if (before.publishedAt) throw new ConflictError();
    const current = parent.currentTermsId
      ? (await termsRows(tx, parent.id, single, parent.currentTermsId))[0]
      : undefined;
    if (current && current.version >= before.version) throw new ConflictError();
    await tx.rows(
      "UPDATE raffle_terms_versions SET published_at=clock_timestamp(),published_by=$1 WHERE id=$2 RETURNING id",
      trace.actor,
      before.id,
    );
  } else {
    const { title, content } = terms.parse(body);
    const hash = createHash("sha256")
      .update(JSON.stringify({ title, content }))
      .digest("hex");
    const row = await tx.one<{ id: string }>(
      `INSERT INTO raffle_terms_versions(event_id,version,title,content,content_hash,created_by)
 SELECT $1,coalesce(max(version),0)+1,$2,$3,$4,$5 FROM raffle_terms_versions WHERE event_id=$1 RETURNING id`,
      parent.id,
      title,
      JSON.stringify(content),
      hash,
      trace.actor,
    );
    id = row!.id;
  }
  const after = (await termsRows(tx, parent.id, single, id))[0]!;
  await AuditService.record(tx, trace, {
    resource: "raffle_terms_version",
    id: after.id,
    action: before
      ? "raffle_terms_version.published"
      : "raffle_terms_version.created",
    before,
    after,
    fields: before ? ["publishedAt"] : ["title", "content"],
  });
  return after;
}
// Shared by the administrative editor and the scheduled lifecycle automations.
export async function applyLifecycle(
  tx: Store,
  old: EventRow,
  op: Command,
  at: Date,
  trace: AuditTrace,
) {
  const activity =
    (op === "cancel" || op === "archive") &&
    !!(await tx.one(
      "SELECT id FROM purchases WHERE event_id=$1 LIMIT 1",
      old.id,
    ));
  if (op === "archive" && activity) throw new ConflictError();
  const data = transition(old, op, at, activity);
  await save(tx, "raffle_events", { ...data, last_action: op }, old.id);
  const after = await eventById(tx, old.id, at);
  await AuditService.record(tx, trace, {
    resource: "raffle_lifecycle",
    action: `raffle_lifecycle.${op}`,
    id: old.id,
    before: old,
    after,
    fields: ["state", "published"],
  });
  return after;
}
export async function edit(
  store: Store,
  actor: Actor,
  requestId: string,
  op: Operation,
  body: Data,
  id?: string,
  childId?: string,
) {
  try {
    return await store.atomic(async (tx) => {
      await authorize(tx, actor, "event.manage", true);
      if (id)
        await tx.rows(
          "SELECT id FROM raffle_events WHERE id=$1 FOR UPDATE",
          id,
        );
      const at = clock.now();
      const old = id ? await eventById(tx, id, at) : undefined;
      const trace = { actor: actor.admin, requestId };
      const { version, eventVersion, ...changes } = body;
      const child = [
        "addPrize",
        "editPrize",
        "archivePrize",
        "addTerms",
        "publishTerms",
      ].includes(op);
      if (!child && eventVersion !== undefined) throw new ValidationError();
      if (old) {
        if (
          old.lastAction === op &&
          (version === old.version || version === old.version - 1)
        )
          return old;
        if (old.archivedAt || old.version !== (child ? eventVersion : version))
          throw new ConflictError();
      }
      if (old && child) {
        if (old.state !== "DRAFT" || old.published) throw new ConflictError();
        const item =
          op === "addTerms" || op === "publishTerms"
            ? await writeTerms(tx, trace, old, body, childId)
            : await writePrize(
                tx,
                trace,
                old,
                { version, ...changes },
                op === "archivePrize",
                childId,
              );
        await save(
          tx,
          "raffle_events",
          {
            last_action: null,
            ...(op === "publishTerms" ? { current_terms_id: item.id } : {}),
          },
          old.id,
        );
        return { ...item, eventVersion: old.version + 1 };
      }
      if (op === "create" || op === "update") {
        const saved = await writeEvent(tx, changes, old);
        const after = await eventById(tx, saved, at);
        await AuditService.record(tx, trace, {
          resource: "raffle_event",
          action: old ? "raffle_event.updated" : "raffle_event.created",
          id: saved,
          before: old,
          after,
          fields: Object.keys(changes),
        });
        return after;
      }
      if (
        !old ||
        op === "addPrize" ||
        op === "editPrize" ||
        op === "archivePrize" ||
        op === "addTerms" ||
        op === "publishTerms"
      )
        throw new ValidationError();
      return applyLifecycle(tx, old, op, at, trace);
    });
  } catch (e) {
    if (e instanceof UniqueConstraintError) throw new ConflictError();
    throw e;
  }
}

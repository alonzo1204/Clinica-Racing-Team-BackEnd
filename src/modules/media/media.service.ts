import { randomUUID } from "node:crypto";
import type { Config } from "../../config/env.js";
import {
  ConflictError,
  ValidationError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../shared/errors/http.js";
import { authorize, permissions } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { AuditService, type Trace } from "../audit/audit.service.js";
import {
  prepare,
  sanitize,
  checksum,
  variants,
  type Variant,
  type Purpose,
} from "./image.js";
import type { StorageProvider } from "./storage.js";
type Asset = {
  id: string;
  storage_key: string;
  visibility: "private" | "public";
  status: "available" | "pending" | "failed" | "archived";
  mime: string;
  checksum: string;
  created_by: string | null;
  variants: Record<string, { checksum: string }>;
};
const key = (a: Asset, v: Variant) =>
  a.visibility + "/" + a.storage_key + "." + v;
function dto(a: Asset) {
  const { storage_key, ...safe } = a;
  void storage_key;
  return safe;
}
async function referenced(tx: Store, id: string) {
  return !!(await tx.one(
    "SELECT 1 FROM media_references WHERE media_id=$1 LIMIT 1",
    id,
  ));
}
async function owned(tx: Store, a: Actor) {
  const p = await permissions(tx, a.admin);
  return p.includes("media.private.read") ? a.admin : null;
}
async function requireAsset(store: Store, id: string, lock = false) {
  const row = await store.one<Asset>(
    "SELECT * FROM media_assets WHERE id=$1" + (lock ? " FOR UPDATE" : ""),
    id,
  );
  if (!row) throw new NotFoundError();
  return row;
}
export class MediaService {
  static async lockPublic(
    tx: Store,
    ids: string[],
    allowed: readonly Purpose[],
  ) {
    if (!tx.transaction) throw Error("Transaction required");
    const keys = [...new Set(ids.map((id) => id.toLowerCase()))];
    if (!keys.length) return;
    const rows = await tx.rows(
      "SELECT id FROM media_assets WHERE id=ANY($1::uuid[]) AND visibility='public' AND status='available' AND purpose=ANY($2::text[]) ORDER BY id FOR UPDATE",
      keys,
      allowed,
    );
    if (rows.length !== keys.length) throw new ValidationError();
  }
  constructor(
    private store: Store,
    private config: Config,
    private storage?: StorageProvider,
  ) {}
  private provider() {
    // Which storage is allowed in production is decided once, by storageFor.
    if (!this.storage)
      throw new ServiceUnavailableError();
    return this.storage;
  }
  async list(a: Actor, page: number, pageSize: number) {
    const rows = await this.store.rows<Asset>(
      "SELECT * FROM media_assets WHERE visibility='public' OR created_by=$1 ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3",
      await owned(this.store, a),
      pageSize,
      (page - 1) * pageSize,
    );
    return rows.map(dto);
  }
  private async allowed(tx: Store, row: Asset, a?: Actor) {
    return (
      row.visibility === "public" ||
      (!!a &&
        row.created_by !== null &&
        row.created_by === (await owned(tx, a)))
    );
  }
  async detail(id: string, a: Actor) {
    const row = await requireAsset(this.store, id);
    if (!(await this.allowed(this.store, row, a))) throw new NotFoundError();
    return dto(row);
  }
  // Stage a private original outside the event transaction. A failed or abandoned
  // upload remains discoverable by the existing pending/failed cleanup process.
  async withReceipt<T>(
    purchaseId: string,
    mime: string,
    bytes: Buffer,
    requestId: string,
    attach: (tx: Store, id: string) => Promise<T>,
  ) {
    const storage = this.provider();
    const image = await prepare(this.config, bytes, mime, true);
    const id = randomUUID();
    const row = await this.store.one<Asset>(
      `INSERT INTO media_assets(id,storage_key,original_name,mime,bytes,checksum,width,height,visibility,purpose,status,variants,receipt_purchase_id)
    VALUES($1,$2,'receipt',$3,$4,$5,$6,$7,'private','receipt','pending','{}',$8) RETURNING *`,
      id,
      randomUUID(),
      image.mime,
      bytes.length,
      image.checksum,
      image.width,
      image.height,
      purchaseId,
    );
    if (!row) throw new ConflictError();
    const trace = { process: "checkout.receipt", requestId } as const;
    try {
      await storage.write(key(row, "original"), bytes);
      if (checksum(await storage.read(key(row, "original"))) !== image.checksum)
        throw new ServiceUnavailableError();
      return await this.store.atomic(async (tx) => {
        const result = await attach(tx, id);
        const saved = await tx.one(
          "UPDATE media_assets SET status='available',available_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1 AND status='pending' RETURNING id",
          id,
        );
        if (!saved) throw new ConflictError();
        await AuditService.record(tx, trace, {
          resource: "media",
          id,
          action: "media.available",
          after: {
            status: "available",
            purpose: "receipt",
            visibility: "private",
          },
        });
        return result;
      });
    } catch (error) {
      await this.fail(id, trace, "pending").catch(() => undefined);
      await this.cleanOne(id, trace).catch(() => undefined);
      throw error;
    }
  }
  async receipt(
    purchaseId: string,
    attemptId: string,
    allowed: () => Promise<boolean>,
  ) {
    if (!(await allowed())) throw new NotFoundError();
    const row = await this.store.one<Asset>(
      `SELECT m.* FROM media_assets m JOIN payment_attempts t ON t.receipt_id=m.id
     WHERE t.purchase_id=$1 AND t.id=$2 AND m.receipt_purchase_id=$1 AND m.status='available' AND m.visibility='private' AND m.purpose='receipt'`,
      purchaseId,
      attemptId,
    );
    if (!row) throw new NotFoundError();
    const data = await this.provider().temporary(
      key(row, "original"),
      new Date(Date.now() + 5000),
      allowed,
    );
    if (checksum(data) !== row.checksum) throw new ServiceUnavailableError();
    return { mime: row.mime, data };
  }
  async upload(
    a: Actor,
    requestId: string,
    purpose: Purpose,
    name: string,
    mime: string,
    bytes: Buffer,
  ) {
    const storage = this.provider();
    const trace = { actor: a.admin, requestId };
    const visibility = purpose === "receipt" ? "private" : "public";
    if (visibility === "private")
      await authorize(this.store, a, "media.private.read");
    const image = await prepare(
      this.config,
      bytes,
      mime,
      visibility === "private",
    );
    const id = randomUUID();
    // Commit the manifest before any file I/O, so even a crash leaves a discoverable key.
    const row = await this.store.atomic(async (tx) => {
      await authorize(tx, a, "media.manage", true);
      const inserted = await tx.one<Asset>(
        `INSERT INTO media_assets(id,storage_key,original_name,mime,bytes,checksum,width,height,visibility,purpose,status,variants,created_by)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11,$12) RETURNING *`,
        id,
        randomUUID(),
        sanitize(name),
        image.mime,
        bytes.length,
        image.checksum,
        image.width,
        image.height,
        visibility,
        purpose,
        JSON.stringify(image.details),
        a.admin,
      );
      if (!inserted) throw new ConflictError();
      await AuditService.record(tx, trace, {
        resource: "media",
        id,
        action: "media.pending",
        after: inserted,
      });
      return inserted;
    });
    try {
      for (const [v, data] of image.outputs) {
        await storage.write(key(row, v), data);
        if (checksum(await storage.read(key(row, v))) !== checksum(data))
          throw new ServiceUnavailableError();
      }
      return await this.store.atomic(async (tx) => {
        await authorize(tx, a, "media.manage", true);
        const active = await tx.one<Asset>(
          "UPDATE media_assets SET status='available',available_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1 AND status='pending' RETURNING *",
          id,
        );
        if (!active) throw new ConflictError();
        await AuditService.record(tx, trace, {
          resource: "media",
          id,
          action: "media.available",
          before: row,
          after: active,
        });
        return dto(active);
      });
    } catch {
      await this.fail(id, trace, "pending");
      await this.cleanOne(id, trace).catch(() => undefined);
      throw new ServiceUnavailableError();
    }
  }
  private async fail(
    id: string,
    trace: Trace,
    from: "pending" | "available",
    store = this.store,
  ) {
    await store.atomic(async (tx) => {
      const row = await requireAsset(tx, id, true);
      if (row.status !== from) return;
      await tx.rows(
        "UPDATE media_assets SET status='failed',updated_at=clock_timestamp() WHERE id=$1 RETURNING id",
        id,
      );
      await AuditService.record(tx, trace, {
        resource: "media",
        id,
        action: "media.failed",
        before: row,
        after: { status: "failed" },
        reason: from === "pending" ? "storage" : "missing",
      });
    });
  }
  async content(id: string, variant: Variant, requestId: string, a?: Actor) {
    const row = await requireAsset(this.store, id);
    if (row.status !== "available" || !(await this.allowed(this.store, row, a)))
      throw new NotFoundError();
    const privateFile = row.visibility === "private";
    const v = privateFile ? "original" : variant;
    if (!privateFile && v === "original") throw new NotFoundError();
    const storage = this.provider();
    let data: Buffer;
    try {
      data = privateFile
        ? await storage.temporary(
            key(row, v),
            new Date(Date.now() + 5000),
            async () => {
              if (!a) return false;
              await authorize(this.store, a, "media.private.read");
              return row.created_by === a.admin;
            },
          )
        : await storage.read(key(row, v));
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      if ((err as NodeJS.ErrnoException).code !== "ENOENT")
        throw new ServiceUnavailableError();
      await this.fail(
        id,
        { process: "media.integrity", requestId },
        "available",
      );
      throw new NotFoundError();
    }
    if (
      checksum(data) !==
      (privateFile ? row.checksum : row.variants[v]?.checksum)
    ) {
      await this.fail(
        id,
        { process: "media.integrity", requestId },
        "available",
      );
      throw new NotFoundError();
    }
    return { data, mime: privateFile ? row.mime : "image/webp", privateFile };
  }
  async archive(id: string, a: Actor, requestId: string) {
    return this.store.atomic(async (tx) => {
      await authorize(tx, a, "media.manage", true);
      const row = await requireAsset(tx, id, true);
      if (!(await this.allowed(tx, row, a))) throw new NotFoundError();
      if (row.status === "archived") return dto(row);
      if (row.status !== "available" || (await referenced(tx, id)))
        throw new ConflictError();
      const result = await tx.one<Asset>(
        "UPDATE media_assets SET status='archived',archived_at=now(),updated_at=now() WHERE id=$1 RETURNING *",
        id,
      );
      if (!result) throw new ConflictError();
      await AuditService.record(
        tx,
        { actor: a.admin, requestId },
        {
          action: "media.archived",
          id,
          resource: "media",
          before: row,
          after: result,
          reason: "archive",
        },
      );
      return dto(result);
    });
  }
  private async cleanOne(id: string, trace: Trace) {
    return this.store.atomic(async (tx) => {
      const row = await tx.one<Asset>(
        `SELECT * FROM media_assets WHERE id=$1 AND cleaned_at IS NULL AND (visibility='public' OR available_at IS NULL) AND
 (status='failed' OR (status='pending' AND updated_at<now()-interval '1 hour')) FOR UPDATE`,
        id,
      );
      if (!row || (await referenced(tx, id))) return false;
      const names: readonly Variant[] =
        row.visibility === "private" ? ["original"] : variants;
      for (const v of names) await this.provider().remove(key(row, v));
      await tx.rows(
        "UPDATE media_assets SET status='failed',cleaned_at=now(),updated_at=now() WHERE id=$1 RETURNING id",
        id,
      );
      await AuditService.record(tx, trace, {
        resource: "media",
        id,
        action: "media.cleaned",
        before: row,
        after: { status: "failed", cleaned: true },
        reason: row.status === "pending" ? "expired" : "storage",
      });
      return true;
    });
  }
  // Scheduled integrity sweep. Only counts are reported, never file contents.
  async verify(limit = 25, store = this.store) {
    const storage = this.provider();
    const trace = {
      process: "media.integrity",
      requestId: randomUUID(),
    } as const;
    const rows = await this.store.rows<Asset>(
      "SELECT * FROM media_assets WHERE status='available' ORDER BY random() LIMIT $1",
      limit,
    );
    let broken = 0;
    for (const row of rows) {
      const names: readonly Variant[] =
        row.visibility === "private" ? ["original"] : variants;
      let intact = true;
      for (const v of names) {
        const expected =
          row.visibility === "private"
            ? row.checksum
            : row.variants[v]?.checksum;
        try {
          intact =
            !!expected &&
            checksum(await storage.read(key(row, v))) === expected;
        } catch (e) {
          if (
            !(e instanceof NotFoundError) &&
            (e as NodeJS.ErrnoException).code !== "ENOENT"
          )
            throw e;
          intact = false;
        }
        if (!intact) break;
      }
      if (!intact) {
        await this.fail(row.id, trace, "available", store);
        broken++;
      }
    }
    return { checked: rows.length, broken };
  }
  async cleanup() {
    this.provider();
    const trace = {
      process: "media.cleanup",
      requestId: randomUUID(),
    } as const;
    const candidates = await this.store.rows<{
      id: string;
    }>(`SELECT id FROM media_assets WHERE cleaned_at IS NULL AND (visibility='public' OR available_at IS NULL) AND
 (status='failed' OR (status='pending' AND updated_at<now()-interval '1 hour'))
 AND NOT EXISTS(SELECT FROM media_references WHERE media_id=media_assets.id) ORDER BY updated_at LIMIT 100`);
    let cleaned = 0;
    for (const { id } of candidates)
      if (await this.cleanOne(id, trace)) cleaned++;
    return cleaned;
  }
}

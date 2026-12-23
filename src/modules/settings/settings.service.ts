import type { z } from "zod";
import { ConflictError, ValidationError } from "../../shared/errors/http.js";
import type { Store } from "../identity/store.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import { AuditService } from "../audit/audit.service.js";
import { patch, publicSettings, settingsSchema } from "./settings.schema.js";
const columns = `id,version,name,legal_name AS "legalName",ruc,description,logo_id AS "logoId",favicon_id AS "faviconId",phones,whatsapp,whatsapp_message AS "whatsappMessage",email,address,location,hours,social,seo,contact,footer`;
type Settings = z.infer<typeof settingsSchema> & {
  version: number;
  id: string;
};
export async function readSettings(store: Store, lock = false) {
  const row = await store.one<Settings>(
    "SELECT " +
      columns +
      " FROM business_settings WHERE singleton" +
      (lock ? " FOR UPDATE" : ""),
  );
  if (!row) throw new ConflictError();
  return row;
}
export async function readPublic(store: Store) {
  const data = publicSettings.parse(await readSettings(store));
  const ids = [data.logoId, data.faviconId].filter((id) => id !== null);
  if (ids.length) {
    const available = await store.rows<{ id: string }>(
      "SELECT id FROM media_assets WHERE visibility='public' AND status='available' AND purpose='branding' AND id=ANY($1::uuid[])",
      ids,
    );
    if (!available.some((x) => x.id === data.logoId)) data.logoId = null;
    if (!available.some((x) => x.id === data.faviconId)) data.faviconId = null;
  }
  return data;
}
export async function updateSettings(
  store: Store,
  a: Actor,
  requestId: string,
  input: z.infer<typeof patch>,
) {
  return store.atomic(async (tx) => {
    await authorize(tx, a, "business.settings.manage", true);
    const prior = await readSettings(tx, true);
    const { version, ...changes } = input;
    if (version !== prior.version) throw new ConflictError();
    const { id, version: oldVersion, ...existing } = prior;
    const v = settingsSchema.parse({ ...existing, ...changes });
    const refs = [
      ...new Set([v.logoId, v.faviconId].filter((x) => x !== null)),
    ];
    if (refs.length) {
      const assets = await tx.rows(
        "SELECT id FROM media_assets WHERE id=ANY($1::uuid[]) AND purpose='branding' AND visibility='public' AND status='available' ORDER BY id FOR UPDATE",
        refs,
      );
      if (assets.length !== refs.length) throw new ValidationError();
    }
    const next = await tx.one<Settings>(
      `UPDATE business_settings SET version=version+1,name=$1,legal_name=$2,ruc=$3,description=$4,logo_id=$5,favicon_id=$6,phones=$7,whatsapp=$8,whatsapp_message=$9,email=$10,address=$11,location=$12,hours=$13,social=$14,seo=$15,contact=$16,footer=$17,updated_by=$18,updated_at=clock_timestamp() WHERE version=$19 RETURNING ` +
        columns,
      v.name,
      v.legalName,
      v.ruc,
      v.description,
      v.logoId,
      v.faviconId,
      JSON.stringify(v.phones),
      v.whatsapp,
      v.whatsappMessage,
      v.email,
      v.address,
      v.location,
      JSON.stringify(v.hours),
      JSON.stringify(v.social),
      JSON.stringify(v.seo),
      v.contact,
      v.footer,
      a.admin,
      oldVersion,
    );
    if (!next) throw new ConflictError();
    await AuditService.record(
      tx,
      { actor: a.admin, requestId },
      {
        resource: "settings",
        action: "settings.updated",
        id,
        before: prior,
        after: next,
        fields: Object.keys(changes),
      },
    );
    return next;
  });
}

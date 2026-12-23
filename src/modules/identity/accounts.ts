import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../shared/errors/http.js";
import { passwordHash } from "./secrets.js";
import { type Actor, current, revoke } from "./sessions.js";
import { Store } from "./store.js";
export type NewAdmin = { email: string; password: string; phone?: string };
async function insert(
  tx: Store,
  form: NewAdmin,
  hash: string,
  role: string,
  actor?: string,
) {
  const admin = await tx.one<{ id: string }>(
    "INSERT INTO admins(email,password_hash,phone) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id",
    form.email,
    hash,
    form.phone ?? null,
  );
  if (!admin) throw new ConflictError();
  await tx.rows(
    "INSERT INTO admin_roles(admin_id,role) VALUES($1,$2) RETURNING role",
    admin.id,
    role,
  );
  await tx.event(
    actor ? "admin.created" : "admin.bootstrap",
    actor ?? admin.id,
    admin.id,
  );
  return admin;
}
export async function bootstrap(store: Store, form: NewAdmin) {
  const hash = await passwordHash(form.password);
  return store.atomic(async (tx) => {
    await tx.rows("SELECT pg_advisory_xact_lock(2026122301)");
    if (await tx.one("SELECT id FROM admins LIMIT 1"))
      throw new ConflictError();
    return insert(tx, form, hash, "owner");
  });
}
export async function permissions(tx: Store, id: string) {
  return (
    await tx.rows<{ permission: string }>(
      "SELECT DISTINCT permission FROM admin_roles JOIN role_permissions USING(role) WHERE admin_id=$1",
      id,
    )
  ).map((r) => r.permission);
}
export async function authorize(
  tx: Store,
  a: Actor,
  capability: string,
  lock = false,
) {
  const user = await current(tx, a, lock);
  if (!(await permissions(tx, a.admin)).includes(capability))
    throw new ForbiddenError();
  return user;
}
export async function createAccount(store: Store, a: Actor, form: NewAdmin) {
  await authorize(store, a, "admin.manage");
  const hash = await passwordHash(form.password);
  return store.atomic(async (tx) => {
    await authorize(tx, a, "admin.manage", true);
    return insert(tx, form, hash, "operator", a.admin);
  });
}
export async function updateAccount(
  store: Store,
  a: Actor,
  id: string,
  change:
    | { role: "operator" | "auditor" }
    | { status: "active" | "disabled" | "blocked" },
) {
  await store.atomic(async (tx) => {
    await authorize(
      tx,
      a,
      "role" in change ? "role.manage" : "admin.manage",
      true,
    );
    if (a.admin === id) throw new ForbiddenError();
    if (!(await tx.one("SELECT id FROM admins WHERE id=$1 FOR UPDATE", id)))
      throw new NotFoundError();
    if (
      await tx.one(
        "SELECT role FROM admin_roles WHERE admin_id=$1 AND role='owner'",
        id,
      )
    )
      throw new ForbiddenError();
    if ("role" in change) {
      const grants = await permissions(tx, a.admin);
      if (
        await tx.one(
          "SELECT permission FROM role_permissions WHERE role=$1 AND NOT(permission=ANY($2::text[]))",
          change.role,
          grants,
        )
      )
        throw new ForbiddenError();
      await tx.rows(
        "UPDATE admin_roles SET role=$2 WHERE admin_id=$1 RETURNING role",
        id,
        change.role,
      );
    } else {
      await tx.rows(
        "UPDATE admins SET status=$2 WHERE id=$1 RETURNING id",
        id,
        change.status,
      );
    }
    await revoke(tx, id);
    await tx.rows(
      "UPDATE verification_challenges SET status='revoked' WHERE subject=$1 AND status='pending' RETURNING id",
      "admin:" + id,
    );
    await tx.event(
      "role" in change ? "role." + change.role : "status." + change.status,
      a.admin,
      id,
    );
  });
}

import { randomUUID } from "node:crypto";
import type { Store } from "../modules/identity/store.js";
import { isTestConnection } from "./connection.js";
import { seedReference } from "../modules/catalog/editor.js";
import { seedMotorcycle } from "../modules/motorcycles/editor.js";
import { normalize } from "../modules/catalog/schema.js";
import { slug } from "../modules/workshop/schema.js";
import { AuditService } from "../modules/audit/audit.service.js";
import { bikes, categories, checked, filters, parent } from "./manifest.js";
import { lot2, lot2Hosts } from "./lot2.js";
const tables = {
  brand: "brands",
  category: "product_categories",
  model: "motorcycle_models",
  product: "products",
  listing: "motorcycle_listings",
};
type Kind = keyof typeof tables;
type Input = Record<string, unknown>;
type Entry = {
  kind: Kind;
  key: string;
  source: string;
  url?: string;
  market?: string;
  year?: number;
  checkedOn?: string;
  build: (id: (key: string) => string) => Input;
};
export function manifest() {
  const rows: Entry[] = [];
  const kn = (code: string) =>
    "https://www.knfilters.com/" + code.toLowerCase() + "-oil-filter";
  for (const name of [...new Set(bikes.map((x) => x.brand)), "K&N"]) {
    const bike = bikes.find((x) => x.brand === name);
    rows.push({
      kind: "brand",
      key: slug.parse(name),
      source: name,
      url: bike?.url ?? kn("KN-303"),
      market: bike?.market ?? "US",
      build: () => ({ name, classification: bike ? "BOTH" : "PRODUCT" }),
    });
  }
  categories.forEach((name, i) => {
    const key = slug.parse(name);
    rows.push({
      kind: "category",
      key,
      source: "MP-13",
      build: (id) => ({
        name,
        order: i,
        parentId: parent[key] ? id("category:" + parent[key]) : null,
      }),
    });
  });
  for (const b of bikes) {
    const meta = {
      source: b.brand,
      url: b.url,
      market: b.market,
      year: b.year,
    };
    rows.push({
      kind: "model",
      key: b.slug,
      ...meta,
      build: (id) => ({
        brandId: id("brand:" + slug.parse(b.brand)),
        name: b.name,
        variant: b.variant ?? null,
        segment: b.segment,
        yearFrom: b.year,
        yearTo: b.year,
        specifications: b.specifications,
      }),
    });
    rows.push({
      kind: "listing",
      key: "demo-" + b.slug,
      ...meta,
      build: (id) => ({
        modelId: id("model:" + b.slug),
        modelYear: b.year,
        code: "DEMO-" + b.slug.toUpperCase(),
        title: ["DEMO", b.brand, b.name, b.variant, b.year]
          .filter(Boolean)
          .join(" "),
        condition: "NEW",
        details: {
          summary: "DEMO · Ficha de referencia",
          description:
            "Ejemplo técnico de una unidad nueva. No representa inventario del taller.",
        },
        priceMode: "CONSULT",
        currency: "PEN",
        availability: "UNAVAILABLE",
      }),
    });
  }
  for (const [code, h, d, t] of filters) {
    rows.push({
      kind: "product",
      key: "kn-filter-" + code.toLowerCase(),
      source: "K&N",
      market: "US",
      url: kn(code),
      build: (id) => ({
        name: "K&N " + code + " Oil Filter",
        sku: "CRT-" + code,
        categoryId: id("category:filtros"),
        brandId: id("brand:k-n"),
        summary: "Filtro de aceite roscado K&N " + code,
        description:
          "Altura " +
          h +
          " mm, diámetro exterior " +
          d +
          " mm y rosca " +
          t +
          ". Comprobar la aplicación en el catálogo del fabricante.",
        identifiers: [{ type: "MPN", code, manufacturerId: id("brand:k-n") }],
        currency: "PEN",
        priceMode: "CONSULT",
        availability: "OUT_OF_STOCK",
      }),
    });
  }
  const extra = lot2();
  const meta = (r: (typeof extra.models)[number]) => ({
    key: r.key,
    ...extra.source(r),
    market: r.market,
    year: r.year,
    checkedOn: r.checkedOn,
  });
  for (const r of extra.brands)
    rows.push({ kind: "brand", ...meta(r), build: () => ({ ...r.payload }) });
  for (const r of extra.models) {
    const { brandKey, ...model } = r.payload;
    rows.push({
      kind: "model",
      ...meta(r),
      build: (id) => ({ ...model, brandId: id("brand:" + String(brandKey)) }),
    });
    if (r.market !== "PE") continue;
    const title = [
      "DEMO",
      String(brandKey).toUpperCase(),
      model.name,
      model.variant,
      r.year,
    ]
      .filter(Boolean)
      .join(" ");
    rows.push({
      kind: "listing",
      ...meta(r),
      key: "demo-" + r.key,
      build: (id) => ({
        modelId: id("model:" + r.key),
        modelYear: r.year,
        code: "DEMO-" + r.key.toUpperCase(),
        title,
        condition: "NEW",
        details: {
          summary: "DEMO · Ficha de referencia",
          description:
            "Ejemplo técnico de una unidad nueva. No representa inventario del taller.",
        },
        priceMode: "CONSULT",
        currency: "PEN",
        availability: "UNAVAILABLE",
      }),
    });
  }
  for (const r of extra.products) {
    const { brandKey, categoryKey, identifiers, description, ...product } =
      r.payload;
    rows.push({
      kind: "product",
      ...meta(r),
      build: (id) => ({
        ...product,
        brandId: id("brand:" + String(brandKey)),
        categoryId: id("category:" + String(categoryKey)),
        // The schema has no unknown availability, so the record says it.
        description:
          String(description) + " Disponibilidad y precio por confirmar.",
        identifiers: (identifiers as Input[]).map(
          ({ manufacturerKey, ...i }) =>
            manufacturerKey
              ? { ...i, manufacturerId: id("brand:" + String(manufacturerKey)) }
              : i,
        ),
        priceMode: "CONSULT",
        price: null,
        availability: "OUT_OF_STOCK",
        fitment: "UNSPECIFIED",
        compatibilities: [],
        images: [],
      }),
    });
  }
  const seen = new Set<string>();
  for (const x of rows) {
    const k = x.kind + ":" + x.key;
    if (
      seen.has(k) ||
      slug.parse(x.key) !== x.key ||
      (!x.url && x.kind !== "category")
    )
      throw Error("Invalid manifest");
    if (x.url) {
      const u = new URL(x.url);
      if (
        u.protocol !== "https:" ||
        ![
          "powersports.honda.com",
          "www.kawasaki.com",
          "cdn2.yamaha-motor.eu",
          "www.knfilters.com",
          ...lot2Hosts,
        ].includes(u.hostname)
      )
        throw Error("Unknown origin");
    }
    seen.add(k);
  }
  return rows;
}
export async function ensureTarget(tx: Store) {
  const test = isTestConnection(tx.db);
  if (
    !test &&
    process.env.NODE_ENV !== "development" &&
    process.env.NODE_ENV !== undefined
  )
    throw Error("Only development or isolated tests");
  const row = await tx.one(
    "SELECT 1 WHERE current_database()=$1 AND current_user=$2 AND current_schema() IS NOT NULL AND ($3::boolean OR (host(inet_server_addr())='127.0.0.1' AND inet_server_port()=5432 AND current_schema()='public'))",
    test ? "clinica_racing_team_test" : "clinica_racing_team_dev",
    test ? "crt_test" : "crt_dev",
    test,
  );
  if (!row) throw Error("Wrong target");
}
export async function importCatalog(store: Store, limit = 200, demo = false) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200)
    throw Error("Invalid limit");
  await ensureTarget(store);
  const ids = new Map<string, string>();
  let created = 0,
    skipped = 0;
  for (const item of manifest()) {
    if (created >= limit) break;
    if (!demo && item.kind === "listing") continue;
    const { kind, key } = item,
      natural = kind + ":" + key;
    await store.atomic(async (tx) => {
      await tx.rows("SELECT pg_advisory_xact_lock(2026122304)");
      const old = await tx.one<{ resource_id: string }>(
        "SELECT resource_id FROM catalog_origins WHERE natural_key=$1",
        natural,
      );
      if (old) {
        ids.set(natural, old.resource_id);
        skipped++;
        return;
      }
      if (demo && kind !== "listing") return;
      const body = {
        ...item.build((k) => {
          const id = ids.get(k);
          if (!id) throw Error("Missing dependency: " + k);
          return id;
        }),
        slug: key,
      } as Input;
      const exists = await tx.one(
        "SELECT id FROM " +
          tables[kind] +
          " WHERE slug=$1" +
          (kind === "brand" ? " OR name_key=$2" : ""),
        key,
        ...(kind === "brand" ? [normalize(String(body.name))] : []),
      );
      if (exists) throw Error("Manual record requires review: " + natural);
      const id =
        kind === "model" || kind === "listing"
          ? await seedMotorcycle(tx, kind === "model", body)
          : await seedReference(tx, kind, body);
      await tx.rows(
        "INSERT INTO catalog_origins(natural_key,resource,resource_id,source,url,market,model_year,checked_on) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING resource_id",
        natural,
        kind,
        id,
        item.source,
        item.url ?? null,
        item.market ?? null,
        item.year ?? null,
        item.checkedOn ?? checked,
      );
      await AuditService.record(
        tx,
        { process: "catalog.import", requestId: randomUUID() },
        { resource: "catalog_origin", action: "catalog_origin.created", id },
      );
      ids.set(natural, id);
      created++;
    });
  }
  return { created, skipped };
}
export async function integrity(store: Store) {
  await ensureTarget(store);
  for (const [kind, table] of Object.entries(tables)) {
    if (
      await store.one(
        "SELECT 1 FROM catalog_origins o LEFT JOIN " +
          table +
          " t ON t.id=o.resource_id WHERE o.resource=$1 AND t.id IS NULL LIMIT 1",
        kind,
      )
    )
      throw Error("Missing " + kind);
  }
  if (
    await store.one(
      "SELECT 1 FROM media_references r LEFT JOIN media_assets m ON m.id=r.media_id WHERE r.media_id IS NOT NULL AND m.id IS NULL LIMIT 1",
    )
  )
    throw Error("Missing media");
  return store.rows(
    "SELECT resource,count(*)::int AS imported FROM catalog_origins GROUP BY resource ORDER BY resource",
  );
}

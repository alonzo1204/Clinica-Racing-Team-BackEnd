import { randomUUID } from "node:crypto";
import type { Config } from "../config/env.js";
import { ensureTarget } from "./catalog.js";
import { isTestConnection } from "./connection.js";
import type { Store } from "../modules/identity/store.js";
import { Sessions } from "../modules/identity/sessions.js";
import { Tokens } from "../modules/identity/secrets.js";
import { newAdmin } from "../modules/identity/schema.js";
import { edit as workshop } from "../modules/workshop/editor.js";
import { edit as promo } from "../modules/commerce/editor.js";
import { edit as raffle } from "../modules/raffles/editor.js";
import { saveMethod } from "../modules/purchases/methods.js";
export async function demoContent(store: Store, c: Config, input: unknown) {
  if (
    c.NODE_ENV !== "development" &&
    !(c.NODE_ENV === "test" && isTestConnection(store.db))
  )
    throw Error("No production demo");
  await ensureTarget(store);
  const form = newAdmin.parse(input);
  const sessions = new Sessions(
    store,
    new Tokens(Buffer.from(c.JWT_SECRET, "hex")),
  );
  const actor = await sessions.tokens.read(
    (await sessions.login(form.email, form.password)).accessToken,
  );
  try {
    const description =
      "DEMO · Ejemplo interno sin oferta comercial ni inventario.";
    const data = {
      service: {
        slug: "demo-revision",
        content: {
          name: "DEMO · Revisión preventiva",
          summary: "Revisión de frenos y transmisión",
          description,
          priceMode: "CONSULT",
        },
      },
      gallery: {
        slug: "demo-taller",
        content: { title: "DEMO · Galería del taller", description },
      },
      banner: {
        placement: "HOME_HERO",
        content: { title: "DEMO · Conoce el taller", description },
      },
    };
    for (const kind of ["service", "gallery", "banner"] as const) {
      if (
        !(await store.one(
          "SELECT id FROM workshop_entries WHERE kind=$1 AND (slug IN ('demo-revision','demo-taller') OR content->>'title'='DEMO · Conoce el taller')",
          kind,
        ))
      )
        await workshop(store, c, actor, randomUUID(), {
          kind,
          action: "created",
          body: data[kind],
        });
    }
    const name = "DEMO · Filtros";
    if (!(await store.one("SELECT id FROM promotions WHERE name=$1", name))) {
      const category = await store.one<{ id: string }>(
        "SELECT resource_id AS id FROM catalog_origins WHERE natural_key='category:filtros'",
      );
      await promo(store, actor, randomUUID(), "promotion", "created", {
        name,
        description,
        categoryId: category!.id,
        discountType: "PERCENTAGE",
        value: "5.00",
        startsAt: "2030-01-01T00:00:00Z",
        endsAt: "2030-02-01T00:00:00Z",
      });
    }
    const method = "DEMO · Sin cobros";
    if (
      !(await store.one("SELECT id FROM payment_methods WHERE name=$1", method))
    )
      await saveMethod(store, actor, randomUUID(), {
        name: method,
        type: "OTHER_MANUAL",
        currency: "PEN",
        holder: "DEMO",
        destination: "DEMO-NO-PAGAR",
        instructions: description,
      });
    const code = "DEMO-CRT-01";
    if (
      !(await store.one("SELECT id FROM raffle_events WHERE code=$1", code))
    ) {
      await raffle(store, actor, randomUUID(), "create", {
        code,
        name: "DEMO · Encuentro de motos",
        summary: description,
        description,
        unitPrice: "1.00",
        currency: "PEN",
        capacity: 10,
        publishAt: "2030-01-01T00:00:00Z",
        opensAt: "2030-01-02T00:00:00Z",
        closesAt: "2030-01-03T00:00:00Z",
        drawAt: "2030-01-04T00:00:00Z",
        timeZone: "America/Lima",
        ticketMode: "INCREMENTAL_POOL",
        numberFrom: 1,
        numberTo: 10,
        blockSize: 5,
        refillThreshold: 1,
        winnerMode: "INTERNAL_DRAW",
      });
    }
    const event = await store.one<{ id: string; version: number }>(
      "SELECT id,version FROM raffle_events WHERE code=$1 AND state='DRAFT' AND NOT published AND name='DEMO · Encuentro de motos'",
      code,
    );
    if (event?.version === 1)
      await raffle(
        store,
        actor,
        randomUUID(),
        "addPrize",
        {
          eventVersion: 1,
          name: "DEMO · Kit de cuidado",
          description,
          deliveryConditions: "DEMO · Sin entrega",
          position: 1,
        },
        event.id,
      );
    if (
      event &&
      event.version <= 2 &&
      !(await store.one(
        "SELECT id FROM raffle_terms_versions WHERE event_id=$1",
        event.id,
      ))
    )
      await raffle(
        store,
        actor,
        randomUUID(),
        "addTerms",
        {
          eventVersion: 2,
          title: "DEMO · Bases",
          content: [{ heading: "Ejemplo", body: description }],
        },
        event.id,
      );
  } finally {
    await sessions.logout(actor, "current");
  }
}

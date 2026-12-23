import { featured } from "../commerce/discovery.js";
import type { Config } from "../../config/env.js";
import type { Store } from "../identity/store.js";
import { readPublic } from "../settings/settings.service.js";
import { NotFoundError } from "../../shared/errors/http.js";
import { find, type Entry } from "./repository.js";
import { allowedCTA, content, image, type Kind, type Query } from "./schema.js";
type Contact = Awaited<ReturnType<typeof readPublic>>;
function publicDTO(e: Entry, c: Config, settings: Contact) {
  const data = content[e.kind].parse(e.content);
  const whats = (message?: string) => {
    if (!settings.whatsapp) return null;
    const url = new URL("https://wa.me/" + settings.whatsapp.slice(1));
    const text = message ?? settings.whatsappMessage;
    if (text) url.searchParams.set("text", text);
    return url.href;
  };
  const action = "cta" in data ? data.cta : undefined;
  const target =
    action?.type === "WHATSAPP" ? whats(action.message) : action?.target;
  const cta =
    action && target && allowedCTA(data, c.CMS_HTTPS_ORIGINS)
      ? { label: action.label, url: target }
      : null;
  const images = e.images.map((i) => {
    const { slot, mediaId, alt, stage } = image.parse(i);
    return {
      slot,
      mediaId,
      alt,
      stage,
      url: c.API_PREFIX + "/public/media/" + mediaId + "/large",
    };
  });
  const shared = {
    id: e.id,
    images,
    description: data.description,
    seo: data.seo,
  };
  if ("name" in data)
    return {
      ...shared,
      name: data.name,
      slug: e.slug,
      category: data.category,
      summary: data.summary,
      benefits: data.benefits,
      priceMode: data.priceMode,
      price: data.price,
      currency: c.APP_CURRENCY,
      featured: e.featured,
      whatsappUrl: whats(data.whatsappMessage),
    };
  if (e.kind === "gallery") {
    const gallery = content.gallery.parse(data);
    return {
      ...shared,
      title: gallery.title,
      slug: e.slug,
      category: gallery.category,
      brand: gallery.brand,
      model: gallery.model,
      projectDate: gallery.projectDate,
      featured: e.featured,
    };
  }
  if (e.kind === "cms") {
    const section = content.cms.parse(data);
    return {
      ...shared,
      key: e.section_key,
      title: section.title,
      subtitle: section.subtitle,
      items: section.items,
      cta,
    };
  }
  const banner = content.banner.parse(data);
  return {
    ...shared,
    title: banner.title,
    subtitle: banner.subtitle,
    placement: e.placement,
    cta,
  };
}
export async function publicList(
  store: Store,
  c: Config,
  kind: Kind,
  q: Query,
) {
  const rows = await find(store, kind, q);
  const settings = await readPublic(store);
  return {
    page: q.page,
    pageSize: q.pageSize,
    items: rows.map((e) => publicDTO(e, c, settings)),
  };
}
export async function publicDetail(
  store: Store,
  c: Config,
  kind: Kind,
  handle: string,
) {
  const [entry] = await find(store, kind, { page: 1, pageSize: 1 }, { handle });
  if (!entry) throw new NotFoundError();
  return publicDTO(entry, c, await readPublic(store));
}
export function home(store: Store, c: Config) {
  return store.atomic(async (tx) => {
    await tx.db.query(
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      { transaction: tx.transaction },
    );
    const settings = await readPublic(tx);
    async function items(kind: Kind, pageSize: number, featured?: "true") {
      const rows = await find(
        tx,
        kind,
        { page: 1, pageSize, featured },
        { home: true },
      );
      return rows.map((e) => publicDTO(e, c, settings));
    }
    return {
      settings,
      featured: await featured(tx),
      banners: await items("banner", 8),
      services: await items("service", 6, "true"),
      gallery: await items("gallery", 6, "true"),
      sections: await items("cms", 6),
    };
  });
}

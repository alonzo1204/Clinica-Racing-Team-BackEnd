import { z } from "zod";
import { pagination } from "../audit/audit.service.js";
export const paths = {
  service: "services",
  banner: "banners",
  gallery: "gallery",
  cms: "cms",
} as const;
export type Kind = keyof typeof paths;
export const kinds = Object.keys(paths) as Kind[];
export const section = z.enum([
  "HOME_INTRO",
  "ABOUT_US",
  "WHY_CHOOSE_US",
  "WORKSHOP_INTRO",
  "CONTACT_INTRO",
  "FAQ",
]);
export const placement = z.enum([
  "HOME_HERO",
  "HOME_SECONDARY",
  "SERVICES",
  "PRODUCTS",
  "MOTORCYCLES",
  "RAFFLES",
]);
export const status = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]);
const plain = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^<>]*$/)
    .refine((v) => !v.includes(String.fromCharCode(0)));
export const slug = z
  .string()
  .trim()
  .max(240)
  .transform((v) =>
    v
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
  )
  .pipe(z.string().min(1).max(120));
export const image = z.strictObject({
  mediaId: z.uuid().transform((id) => id.toLowerCase()),
  slot: z.enum([
    "primary",
    "desktop",
    "mobile",
    "cover",
    "additional",
    "section",
    "og",
  ]),
  alt: plain(240),
  stage: z.enum(["BEFORE", "AFTER", "PROCESS", "RESULT"]).optional(),
});
export type Image = z.infer<typeof image>;
export const requiredSlot = {
  service: "primary",
  banner: "desktop",
  gallery: "cover",
  cms: null,
} as const;
const slots: Record<Kind, string[]> = {
  service: ["primary", "additional", "og"],
  banner: ["desktop", "mobile", "og"],
  gallery: ["cover", "additional", "og"],
  cms: ["section", "og"],
};
export const purposes = {
  service: ["service"],
  gallery: ["gallery"],
  banner: ["banner"],
  cms: ["branding", "service", "gallery", "banner"],
} as const;
const seo = z
  .strictObject({
    title: plain(100).optional(),
    description: plain(320).optional(),
  })
  .optional();
const description = plain(5000);
const base = { title: plain(150), description, seo };
const title = plain(80);
export const cta = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("INTERNAL"),
    label: title,
    target: z
      .string()
      .max(512)
      .regex(/^\/(?!\/)[a-zA-Z0-9/_-]*(?:#[\w-]+)?$/)
      .refine((x) => !x.includes("//") && !x.split("/").includes("..")),
  }),
  z.strictObject({
    type: z.literal("HTTPS"),
    label: title,
    target: z
      .string()
      .max(512)
      .refine((x) => {
        try {
          const u = new URL(x);
          return (
            x.startsWith("https://") &&
            u.protocol === "https:" &&
            !u.username &&
            !u.password &&
            !/[\s\\<>]/.test(x)
          );
        } catch {
          return false;
        }
      }),
  }),
  z.strictObject({
    type: z.literal("WHATSAPP"),
    label: title,
    message: plain(500).optional(),
  }),
]);
export const content = {
  service: z
    .strictObject({
      name: plain(150),
      summary: plain(320),
      description,
      category: plain(100).optional(),
      benefits: z.array(plain(240)).max(20).optional(),
      priceMode: z.enum(["FIXED", "FROM", "CONSULT"]),
      price: z
        .string()
        .regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/)
        .optional(),
      whatsappMessage: plain(500).optional(),
      seo,
    })
    .refine((v) =>
      v.priceMode === "CONSULT" ? v.price === undefined : v.price !== undefined,
    ),
  banner: z.strictObject({
    ...base,
    description: description.optional(),
    subtitle: plain(240).optional(),
    cta: cta.optional(),
  }),
  gallery: z.strictObject({
    ...base,
    category: plain(100).optional(),
    brand: plain(80).optional(),
    model: plain(100).optional(),
    projectDate: z.iso.date().optional(),
  }),
  cms: z.strictObject({
    ...base,
    subtitle: plain(240).optional(),
    cta: cta.optional(),
    items: z
      .array(z.strictObject({ title: plain(150), text: plain(1200) }))
      .max(30)
      .optional(),
  }),
};
export type Content = z.infer<(typeof content)[Kind]>;
export function allowedCTA(data: Content, origins: readonly string[]) {
  return (
    !("cta" in data && data.cta?.type === "HTTPS") ||
    origins.includes(new URL(data.cta.target).origin)
  );
}
const order = z.number().int().min(0).max(10000);
const date = z.iso.datetime({ offset: true }).nullable();
export const version = z.number().int().positive().max(2147483646);
export const revision = z.strictObject({ version });
export function schema(
  kind: Kind,
  origins: readonly string[],
  retiring = false,
) {
  return z
    .strictObject({
      content: content[kind],
      images: z.array(image).max(24).default([]),
      order: order.default(0),
      featured: z.boolean().default(false),
      priority: order.default(0),
      publishAt: date.default(null),
      unpublishAt: date.default(null),
      slug: slug.optional(),
      key: section.optional(),
      placement: placement.optional(),
    })
    .refine((v) => {
      if (!retiring && !allowedCTA(v.content, origins)) return false;
      if ((kind === "cms") !== !!v.key || (kind === "banner") !== !!v.placement)
        return false;
      if (kind !== "service" && kind !== "gallery" && (v.featured || v.slug))
        return false;
      if (kind !== "banner" && v.priority !== 0) return false;
      if (
        v.publishAt &&
        v.unpublishAt &&
        Date.parse(v.publishAt) >= Date.parse(v.unpublishAt)
      )
        return false;
      const seen = new Set<string>();
      return v.images.every((i) => {
        const unique = i.slot === "additional" ? i.slot + i.mediaId : i.slot;
        if (seen.has(unique) || !slots[kind].includes(i.slot)) return false;
        seen.add(unique);
        return (
          (kind === "gallery" && ["cover", "additional"].includes(i.slot)) ===
          !!i.stage
        );
      });
    });
}
export type Data = z.infer<ReturnType<typeof schema>>;
export const changes = z
  .strictObject({
    version,
    content: z.unknown().optional(),
    images: z.array(image).max(24).optional(),
    publishAt: date.optional(),
    unpublishAt: date.optional(),
    order: order.optional(),
    featured: z.boolean().optional(),
    priority: order.optional(),
    placement: placement.optional(),
  })
  .refine((x) => Object.keys(x).length > 1);
export const query = z.strictObject({
  ...pagination,
  q: plain(80).optional(),
  featured: z.enum(["true", "false"]).optional(),
  placement: placement.optional(),
});
export const adminQuery = query.extend({ status: status.optional() });
export type Query = z.infer<typeof adminQuery>;
export type Action =
  "created" | "updated" | "published" | "unpublished" | "archived";

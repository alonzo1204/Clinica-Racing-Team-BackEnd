import { z } from "zod";
import { phone } from "../verification/provider.js";
const text = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^<>]*$/)
    .refine((v) => !v.includes(String.fromCharCode(0)));
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const slot = z
  .strictObject({ open: clock, close: clock })
  .refine((x) => x.open < x.close);
const https = z
  .url({ protocol: /^https$/ })
  .max(512)
  .refine((x) => {
    const u = new URL(x);
    return !u.username && !u.password && !u.search && !u.hash;
  });
const coordinates = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export const settingsSchema = z.strictObject({
  name: text(120).nullable(),
  legalName: text(180).nullable(),
  ruc: z
    .string()
    .regex(/^\d{11}$/)
    .nullable(),
  description: text(2000).nullable(),
  logoId: z.uuid().nullable(),
  faviconId: z.uuid().nullable(),
  phones: z.array(phone).max(6),
  whatsapp: phone.nullable(),
  whatsappMessage: text(500).nullable(),
  email: z.email().max(254).nullable(),
  address: text(300).nullable(),
  location: coordinates.nullable(),
  hours: z.partialRecord(
    z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
    z
      .array(slot)
      .max(4)
      .refine((s) => s.every((v, i) => i === 0 || s[i - 1]!.close <= v.open)),
  ),
  social: z.partialRecord(
    z.enum(["facebook", "instagram", "youtube", "tiktok", "x", "linkedin"]),
    https,
  ),
  seo: z.strictObject({
    title: text(100).optional(),
    description: text(320).optional(),
  }),
  contact: text(500).nullable(),
  footer: text(500).nullable(),
});
export const patch = settingsSchema
  .partial()
  .extend({ version: z.number().int().min(0).max(2147483646) })
  .refine((v) => Object.keys(v).length > 1);
export const publicSettings = settingsSchema
  .pick({
    name: true,
    description: true,
    logoId: true,
    faviconId: true,
    phones: true,
    whatsapp: true,
    whatsappMessage: true,
    email: true,
    address: true,
    location: true,
    hours: true,
    social: true,
    seo: true,
    contact: true,
    footer: true,
  })
  .strip();

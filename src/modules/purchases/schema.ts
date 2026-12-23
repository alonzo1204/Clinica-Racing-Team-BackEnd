import { z } from "zod";
import { email, password } from "../identity/secrets.js";
import { phone } from "../verification/provider.js";
import { channel, proof } from "../identity/schema.js";
import { id, currency } from "../catalog/schema.js";
import { version } from "../workshop/schema.js";
import { pagination } from "../audit/audit.service.js";
import { isSupportedCountry } from "libphonenumber-js/max";
const text = (n: number) =>
  z
    .string()
    .normalize("NFKC")
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^<>]*$/)
    .refine((v) => !v.includes(String.fromCharCode(0)));
const names = text(90).regex(/^[\p{L}\p{M} .'-]+$/u);
export const profile = z
  .strictObject({
    firstName: names,
    lastName: names,
    country: z
      .string()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/)
      .refine((x) => isSupportedCountry(x)),
    email,
    phone: phone.optional(),
    documentType: z.enum(["DNI", "PASSPORT", "CE"]).optional(),
    documentNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{6,20}$/)
      .optional(),
  })
  .refine((p) => {
    if (!!p.documentType !== !!p.documentNumber) return false;
    if (p.documentType === "DNI")
      return p.country === "PE" && /^\d{8}$/.test(p.documentNumber!);
    if (p.documentType === "CE")
      return p.country === "PE" && /^[A-Z0-9]{9,12}$/.test(p.documentNumber!);
    return true;
  });
export type Profile = z.infer<typeof profile>;
const mail = z.enum(["EMAIL_LINK", "EMAIL_OTP"]);
export const register = z.strictObject({ email, channel: mail });
export const activation = z.strictObject({
  profile,
  password,
  channel: mail,
  proof,
});
export const login = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});
export const recovery = register.extend({ password, proof });
export const changePassword = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  password,
});
const contactFields = z.strictObject({
  purpose: z.enum([
    "EMAIL_VERIFICATION",
    "PHONE_VERIFICATION",
    "EMAIL_CHANGE",
    "PHONE_CHANGE",
  ]),
  channel,
  newEmail: email.optional(),
  newPhone: phone.optional(),
  currentPassword: password.optional(),
});
function validContact(v: z.infer<typeof contactFields>) {
  return (
    (v.channel === "SMS_OTP") === v.purpose.startsWith("PHONE") &&
    !!v.newEmail === (v.purpose === "EMAIL_CHANGE") &&
    !!v.newPhone === (v.purpose === "PHONE_CHANGE") &&
    !!v.currentPassword === v.purpose.endsWith("_CHANGE")
  );
}
export const contact = contactFields.refine(validContact);
export const contactProof = contactFields
  .extend({ proof })
  .refine(validContact);
export const claim = z.strictObject({ channel: mail });
export const claimProof = claim.extend({ proof });
export const methods = z.strictObject({
  name: text(100),
  type: z.enum(["YAPE", "PLIN", "BANK_TRANSFER", "OTHER_MANUAL"]),
  currency,
  holder: text(150),
  destination: text(120),
  instructions: text(800),
  qrId: id.nullable().default(null),
  position: z.int().min(0).max(10000).default(0),
});
export const methodPatch = z
  .looseObject({ version })
  .refine((v) => Object.keys(v).length > 1);
const units = z.int().min(1).max(2147483647);
export const policy = z.strictObject({
  eventVersion: version,
  minUnits: units,
  maxUnits: units,
  durationMinutes: z.int().min(1).max(1440),
  activeLimit: z.int().min(1).max(100),
  expiryPolicy: z.literal("RELEASE_UNPAID"),
  requirePhone: z.boolean(),
  requireDocument: z.boolean(),
  methodIds: z
    .array(id)
    .max(30)
    .refine((x) => new Set(x).size === x.length),
});
export const checkout = z.strictObject({
  units,
  termsId: id,
  accepted: z.literal(true),
  idempotencyKey: z.uuidv4().toLowerCase(),
  guest: profile.optional(),
});
export const attempt = z.strictObject({
  methodId: id,
  declared: z.string().regex(/^(?:0|[1-9]\d{0,21})\.\d{2}$/),
  reference: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9./_-]{1,80}$/),
  operationAt: z.iso
    .datetime({ offset: true })
    .refine((x) => !x.startsWith("0000") && Number.isFinite(Date.parse(x))),
  version,
});
export const reject = z.strictObject({
  version,
  reason: z.enum([
    "UNREADABLE",
    "INVALID_REFERENCE",
    "WRONG_DESTINATION",
    "AMOUNT_MISMATCH",
    "OTHER",
  ]),
});
export const page = z.strictObject(pagination);
export const statuses = z.enum([
  "PENDING_PAYMENT",
  "UNDER_REVIEW",
  "PAYMENT_REJECTED",
  "EXPIRED",
  "CANCELLED",
  "CONFIRMED",
]);
export const purchaseQuery = page.extend({
  eventId: id.optional(),
  status: statuses.optional(),
});
export const customerQuery = page.extend({
  registered: z.enum(["true", "false"]).optional(),
});
export const participantQuery = page.extend({
  eventId: id.optional(),
  customerId: id.optional(),
});
export const methodQuery = page.extend({
  currency: currency.optional(),
  active: z.enum(["true", "false"]).optional(),
});

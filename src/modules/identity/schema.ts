import { z } from "zod";
import { email, password } from "./secrets.js";
import { phone, channels } from "../verification/provider.js";
export const newAdmin = z.strictObject({
  email,
  password,
  phone: phone.optional(),
});
export const channel = z.enum(channels);
export const proof = z.string().regex(/^(?:[0-9]{6}|[\w-]{43})$/);

import type { Response } from "express";
export function success(res: Response, data: unknown) {
  res.json({ success: true, data, meta: {} });
}

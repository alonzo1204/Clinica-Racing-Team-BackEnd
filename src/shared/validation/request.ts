import type { RequestHandler } from "express";
import type { ZodType } from "zod";
import { ValidationError } from "../errors/http.js";
export function validate(schema: ZodType): RequestHandler {
  return async (req, res, next) => {
    const parsed = await schema.safeParseAsync({
      body: req.body,
      query: req.query,
      params: req.params,
    });
    if (!parsed.success) throw new ValidationError();
    res.locals.input = parsed.data;
    next();
  };
}

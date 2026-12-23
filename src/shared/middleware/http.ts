import { randomUUID } from "node:crypto";
import type { RequestHandler, ErrorRequestHandler } from "express";
import type { Logger } from "pino";
import {
  BadRequestError,
  HttpError,
  InternalServerError,
} from "../errors/http.js";
export function observe(log: Logger): RequestHandler {
  return (req, res, next) => {
    const requestId = randomUUID();
    const start = performance.now();
    res.locals.requestId = requestId;
    res.setHeader("X-Request-ID", requestId);
    res.once("finish", () =>
      log.info(
        {
          requestId,
          method: req.method,
          route: res.locals.route ?? "unmatched",
          status: res.statusCode,
          durationMs: Math.round(performance.now() - start),
        },
        "http",
      ),
    );
    next();
  };
}
function normalize(err: unknown) {
  if (err instanceof HttpError) return err;
  if (err instanceof URIError) return new BadRequestError();
  if (err instanceof Error && "type" in err) {
    switch (err.type) {
      case "entity.too.large":
        return new HttpError(413, "PAYLOAD_TOO_LARGE", "Payload too large");
      case "charset.unsupported":
      case "encoding.unsupported":
        return new HttpError(
          415,
          "UNSUPPORTED_ENCODING",
          "Unsupported encoding",
        );
      case "entity.parse.failed":
      case "request.aborted":
      case "request.size.invalid":
        return new BadRequestError();
    }
  }
  return new InternalServerError();
}
export function handleError(log: Logger): ErrorRequestHandler {
  return (err: unknown, _req, res, next) => {
    const { requestId } = res.locals;
    const e = normalize(err);
    if (e.status >= 500)
      log.error({ requestId, code: e.code }, "request failed");
    if (res.headersSent) {
      next(e);
      return;
    }
    res.status(e.status).json({
      success: false,
      error: { code: e.code, message: e.message },
      requestId,
    });
  };
}

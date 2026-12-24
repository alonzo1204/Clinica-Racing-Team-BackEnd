import { readFileSync } from "node:fs";
import { Router } from "express";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { connect } from "../../src/database/connection.js";
import { config } from "../helpers/config.js";

type Layer = {
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
  mount?: string;
};
// Express keeps no mount path on a layer, so record it while the app is built.
function registered() {
  const proto = Router.prototype as unknown as {
    use: (...a: unknown[]) => { stack: Layer[] };
  };
  const original = proto.use;
  proto.use = function (this: { stack: Layer[] }, ...args: unknown[]) {
    const before = this.stack.length;
    const result = original.apply(this, args);
    if (typeof args[0] === "string")
      for (const layer of this.stack.slice(before)) layer.mount = args[0];
    return result;
  };
  try {
    const db = connect(config);
    const app = createApp(config, async () => {}, undefined, { db });
    const found = new Set<string>();
    const walk = (stack: Layer[], base: string) => {
      for (const layer of stack) {
        if (layer.route)
          for (const method of Object.keys(layer.route.methods))
            found.add(method + " " + clean(base + layer.route.path));
        else if (layer.handle.stack)
          walk(layer.handle.stack, base + (layer.mount ?? ""));
      }
    };
    walk((app as unknown as { router: { stack: Layer[] } }).router.stack, "");
    return found;
  } finally {
    proto.use = original;
  }
}
const clean = (path: string) =>
  path
    .replace(/:\w+|\{\w+\}/g, "{}")
    .replace(/\/{2,}/g, "/")
    .replace(/(.)\/$/, "$1");

describe("OpenAPI contract", () => {
  const spec = JSON.parse(readFileSync("openapi.json", "utf8")) as {
    servers?: { url: string }[];
    paths: Record<string, Record<string, unknown>>;
  };
  it("resolves every reference", () => {
    const missing = new Set<string>();
    const walk = (node: unknown) => {
      if (!node || typeof node !== "object") return;
      const ref = (node as { $ref?: unknown }).$ref;
      if (typeof ref === "string") {
        const target = ref
          .slice(2)
          .split("/")
          .reduce<unknown>(
            (at, key) => (at as Record<string, unknown> | undefined)?.[key],
            spec,
          );
        if (!ref.startsWith("#/") || target === undefined) missing.add(ref);
      }
      Object.values(node).forEach(walk);
    };
    walk(spec);
    expect([...missing]).toEqual([]);
  });
  it("documents exactly the registered routes", () => {
    const documented = new Set<string>();
    for (const [path, item] of Object.entries(spec.paths))
      for (const method of Object.keys(item))
        if (["get", "post", "put", "patch", "delete"].includes(method))
          documented.add(
            method +
              " " +
              clean(
                path.startsWith(config.API_PREFIX)
                  ? path
                  : config.API_PREFIX + path,
              ),
          );
    const actual = registered();
    expect({
      undocumented: [...actual].filter((r) => !documented.has(r)).sort(),
      unregistered: [...documented].filter((r) => !actual.has(r)).sort(),
    }).toEqual({ undocumented: [], unregistered: [] });
  });
});

import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Logger } from "pino";
import type { Store } from "../identity/store.js";
import type { MediaService } from "../media/media.service.js";
import { ConflictError } from "../../shared/errors/http.js";
import { raise } from "./incidents.js";
import type { OcrEngine } from "../ocr/engine.js";
import type { Providers } from "../providers/provider.js";
import { handlers } from "./handlers.js";
import {
  claim,
  heartbeat,
  recover,
  schedule,
  settle,
  CancelRequestedError,
  LeaseLostError,
  type Lease,
  type Outcome,
} from "./repository.js";
export class UncertainEffectError extends Error {
  constructor(readonly detail = "EXTERNAL_EFFECT_UNCERTAIN") {
    super("Uncertain external effect");
  }
}
const HEARTBEAT_MS = 10000;
const POLL_MS = 5000;
const GRACE_MS = 15000;
type Options = {
  name?: string;
  media?: MediaService;
  providers?: Providers;
  ocr?: OcrEngine;
  log?: Logger;
  codes?: readonly string[];
  pollMs?: number;
};
const name = (value?: string) => {
  const id = value ?? "worker-" + randomUUID().slice(0, 8);
  if (!/^[a-z0-9-]{1,64}$/.test(id))
    throw new RangeError("Invalid worker name");
  return id;
};
abstract class Loop {
  protected stopping = false;
  private running?: Promise<void>;
  constructor(
    protected readonly store: Store,
    protected readonly options: Options = {},
  ) {}
  protected abstract tick(): Promise<boolean>;
  protected abstract shutdown(): void;
  async run() {
    const poll = this.options.pollMs ?? POLL_MS;
    this.running = (async () => {
      while (!this.stopping) {
        let busy = false;
        try {
          busy = await this.tick();
        } catch (e) {
          this.options.log?.error(
            { reason: e instanceof Error ? e.name : "unknown" },
            "automation cycle failed",
          );
        }
        if (!busy && !this.stopping) await delay(poll);
      }
    })();
    await this.running;
  }
  async stop() {
    if (this.stopping) return;
    this.stopping = true;
    this.shutdown();
    await Promise.race([
      this.running ?? Promise.resolve(),
      delay(GRACE_MS * 2, undefined, { ref: false }),
    ]);
  }
}
export class Worker extends Loop {
  private readonly worker = name(this.options.name);
  private current?: AbortController;
  protected shutdown() {
    setTimeout(() => this.current?.abort("SHUTDOWN"), GRACE_MS).unref();
  }
  // One acquisition, one execution, one settlement. Nothing stays in memory.
  protected async tick() {
    const lease = await claim(this.store, this.worker, this.options.codes);
    if (!lease) return false;
    await this.execute(lease);
    return !this.stopping;
  }
  // Single cycle, for operational checks and tests.
  async once() {
    return this.tick();
  }
  private async beat(lease: Lease, controller: AbortController) {
    const state = await heartbeat(this.store, lease).catch(() => "LIVE");
    if (state === "CANCEL") controller.abort("CANCELLED");
    else if (state === "LOST") controller.abort("LEASE_LOST");
  }
  private async execute(lease: Lease) {
    const handler = handlers[lease.job.definition_code];
    const controller = new AbortController();
    this.current = controller;
    let beating = false;
    const beat = setInterval(() => {
      if (beating) return;
      beating = true;
      void this.beat(lease, controller).finally(() => (beating = false));
    }, HEARTBEAT_MS);
    beat.unref();
    const deadline = setTimeout(
      () => controller.abort("TIMEOUT"),
      lease.job.timeout_seconds * 1000 - 2000,
    );
    deadline.unref();
    let outcome: Outcome = "FAILED";
    let error: string | undefined;
    let effects: Record<string, number> | undefined;
    try {
      if (!handler) error = "UNKNOWN_HANDLER";
      else {
        effects = await handler({
          store: this.store,
          lease,
          requestId: randomUUID(),
          signal: controller.signal,
          media: this.options.media,
          providers: this.options.providers,
          ocr: this.options.ocr,
        });
        outcome = "COMPLETED";
      }
    } catch (e) {
      if (e instanceof CancelRequestedError) {
        outcome = "CANCELLED";
        error = "CANCELLED";
      } else if (e instanceof LeaseLostError) {
        error = "LEASE_LOST";
      } else if (e instanceof UncertainEffectError) {
        outcome = "UNCERTAIN";
        error = "UNCERTAIN_EFFECT";
      } else if (e instanceof ConflictError) {
        outcome = "RETRY";
        error = "BUSINESS_CONFLICT";
      } else {
        outcome = "RETRY";
        error = "HANDLER_ERROR";
      }
    } finally {
      clearInterval(beat);
      clearTimeout(deadline);
      this.current = undefined;
    }
    if (error === "LEASE_LOST") {
      this.options.log?.warn(
        { code: lease.job.definition_code },
        "automation lease lost",
      );
      return;
    }
    if (
      controller.signal.aborted &&
      outcome !== "UNCERTAIN" &&
      outcome !== "COMPLETED"
    ) {
      const reason = String(controller.signal.reason ?? "ABORTED");
      outcome = reason === "CANCELLED" ? "CANCELLED" : "TIMEOUT";
      error = reason === "CANCELLED" ? "CANCELLED" : "TIMEOUT";
    }
    const status = await settle(this.store, lease, outcome, error, effects);
    this.options.log?.info(
      { code: lease.job.definition_code, outcome, status: status ?? "LOST" },
      "automation job settled",
    );
  }
}
export class Scheduler extends Loop {
  protected shutdown() {}
  // Planning and lease recovery share the scheduler process.
  protected async tick() {
    const planned = await schedule(this.store);
    const abandoned = await recover(this.store);
    for (const job of abandoned)
      await this.store.atomic((tx) =>
        raise(
          tx,
          { process: "automation.scheduler", requestId: randomUUID() },
          "JOB_ABANDONED",
          job.id,
          job.status === "FAILED" ? "HIGH" : "MEDIUM",
          { code: job.definition_code, attempts: job.attempts },
        ),
      );
    if (planned.created || abandoned.length)
      this.options.log?.info(
        { created: planned.created, recovered: abandoned.length },
        "automation schedule advanced",
      );
    return false;
  }
}

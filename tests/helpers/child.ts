import { spawn, type ChildProcess } from "node:child_process";
import type { Store } from "../../src/modules/identity/store.js";

export type Message = {
  stage: string;
  jobId: string;
  error?: string;
  settled?: string;
};
const next = (child: ChildProcess, output: () => string) =>
  new Promise<Message>((resolve, reject) => {
    const timer = setTimeout(
      () => done(reject, Error("Child timed out " + output())),
      20000,
    );
    const onMessage = (m: Message) =>
      m.stage === "failed"
        ? done(reject, Error("Child failed: " + m.error))
        : done(resolve, m);
    const onExit = () => done(reject, Error("Child exited " + output()));
    function done<T>(settle: (value: T) => void, value: T) {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
      settle(value);
    }
    child.on("message", onMessage);
    child.on("exit", onExit);
  });
// Only processes started here are ever signalled.
export async function startChild(
  store: Store,
  mode: string,
  schema: string,
  code = "",
  at = "",
) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/helpers/crash-child.ts", mode, schema, code, at],
    { stdio: ["ignore", "ignore", "pipe", "ipc"], env: process.env },
  );
  let errors = "";
  child.stderr!.on("data", (chunk: Buffer) => {
    errors = (errors + chunk.toString()).slice(-2000);
  });
  const receive = () => next(child, () => errors);
  const first = await receive().catch((e: unknown) => {
    child.kill("SIGKILL");
    throw e;
  });
  return {
    first,
    receive,
    send: (message: string) => child.send(message),
    // Terminates without any cleanup and waits until PostgreSQL drops the session.
    async kill() {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise((resolve) => child.once("exit", resolve));
        child.kill("SIGKILL");
        await exited;
      }
      for (let i = 0; i < 200; i++) {
        const open = await store.one(
          "SELECT pid FROM pg_stat_activity WHERE application_name=$1",
          "crash-" + child.pid,
        );
        if (!open) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw Error("Database session survived the process");
    },
  };
}

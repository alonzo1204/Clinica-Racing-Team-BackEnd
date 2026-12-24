// Work that must not delay a response, so timing reveals nothing about whether
// an account exists. Bounded, and drained on shutdown.
const pending = new Set<Promise<unknown>>();
export function background(
  work: () => Promise<unknown>,
  failed: () => unknown = () => undefined,
) {
  const report = () =>
    Promise.resolve()
      .then(failed)
      .catch(() => undefined);
  if (pending.size >= 100) return void report();
  const task: Promise<unknown> = work()
    .catch(report)
    .finally(() => pending.delete(task));
  pending.add(task);
}
export async function drain() {
  while (pending.size) await Promise.all(pending);
}

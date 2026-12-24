import { setTimeout as delay } from "node:timers/promises";
// PostgreSQL guarantees these transactions rolled back, so running the same
// database-only work again cannot apply it twice.
const rolledBack = ["40P01", "40001"];
export async function retryOnDeadlock<T>(work: () => Promise<T>) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (e) {
      const code = (e as { original?: { code?: string } }).original?.code;
      if (attempt >= 3 || !rolledBack.includes(code ?? "")) throw e;
      await delay(20 * attempt + Math.random() * 30);
    }
  }
}

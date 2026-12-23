import { ServiceUnavailableError } from "../../shared/errors/http.js";
export type Probe = () => Promise<unknown>;
export async function checkReady(probe: Probe, ms = 2500) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      probe(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new ServiceUnavailableError()), ms);
      }),
    ]);
  } catch {
    throw new ServiceUnavailableError();
  } finally {
    clearTimeout(timer);
  }
}

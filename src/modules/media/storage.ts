import { lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { CloudStorage, serviceAccount } from "./gcs-storage.js";
import {
  NotFoundError,
  ServiceUnavailableError,
} from "../../shared/errors/http.js";
export interface StorageProvider {
  write(key: string, bytes: Buffer): Promise<void>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  temporary(
    key: string,
    deadline: Date,
    authorize: () => Promise<boolean>,
  ): Promise<Buffer>;
}
// Every adapter, local or cloud, accepts exactly these keys.
export function assertStorageKey(key: string) {
  if (
    !/^(public|private)\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(thumbnail|medium|large|original)$/.test(
      key,
    ) ||
    key.startsWith("private/") !== key.endsWith(".original")
  )
    throw new NotFoundError();
}
export const maxObjectBytes = 32 * 1024 * 1024;
// Applies key, size and time limits to any adapter, so none can forget them.
export function bounded(inner: StorageProvider, ms = 10000): StorageProvider {
  async function within<T>(key: string, work: () => Promise<T>) {
    assertStorageKey(key);
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        work(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new ServiceUnavailableError()), ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    write: async (key, bytes) => {
      if (!bytes.length || bytes.length > maxObjectBytes)
        throw new ServiceUnavailableError();
      await within(key, () => inner.write(key, bytes));
    },
    read: (key) => within(key, () => inner.read(key)),
    remove: (key) => within(key, () => inner.remove(key)),
    temporary: (key, deadline, authorize) =>
      within(key, () => inner.temporary(key, deadline, authorize)),
  };
}
// The single place a storage adapter plugs in. With a bucket and its service
// account, files go to Cloud Storage; without them production has no storage
// and uploads answer 503.
export function storageFor(c: {
  NODE_ENV: string;
  MEDIA_BUCKET: string;
  MEDIA_CREDENTIALS_BASE64: string;
}) {
  const provider =
    c.MEDIA_BUCKET && c.MEDIA_CREDENTIALS_BASE64
      ? new CloudStorage(
          c.MEDIA_BUCKET,
          serviceAccount(c.MEDIA_CREDENTIALS_BASE64),
        )
      : LocalStorage.forEnvironment(c.NODE_ENV);
  return provider && bounded(provider);
}
export class LocalStorage implements StorageProvider {
  static forEnvironment(environment: string) {
    return environment === "production"
      ? undefined
      : new LocalStorage(".crt-media-" + environment, environment);
  }
  private root: string;
  constructor(root: string, environment: string) {
    if (!["development", "test"].includes(environment))
      throw new ServiceUnavailableError();
    this.root = resolve(root);
  }
  private async path(key: string) {
    assertStorageKey(key);
    const dir = join(this.root, key.split("/")[0]!);
    for (const folder of [this.root, dir]) {
      try {
        await mkdir(folder, { mode: 0o700 });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      const stat = await lstat(folder);
      if (
        !stat.isDirectory() ||
        stat.isSymbolicLink() ||
        (await realpath(folder)) !== folder
      )
        throw new NotFoundError();
    }
    return join(this.root, key);
  }
  async write(key: string, bytes: Buffer) {
    const file = await open(await this.path(key), "wx", 0o600);
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
  }
  async read(key: string) {
    const path = await this.path(key);
    const stat = await lstat(path);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      stat.size > maxObjectBytes
    )
      throw new NotFoundError();
    const file = await open(path, "r");
    try {
      const current = await file.stat();
      if (
        current.ino !== stat.ino ||
        current.dev !== stat.dev ||
        current.nlink !== 1
      )
        throw new NotFoundError();
      return await file.readFile();
    } finally {
      await file.close();
    }
  }
  async temporary(
    key: string,
    deadline: Date,
    authorize: () => Promise<boolean>,
  ) {
    if (!(await authorize()) || Date.now() >= deadline.getTime())
      throw new NotFoundError();
    return this.read(key);
  }
  async remove(key: string) {
    try {
      const path = await this.path(key);
      const stat = await lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
        throw new NotFoundError();
      await unlink(path);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
}

import { QueryTypes, type Sequelize, type Transaction } from "sequelize";
export class Store {
  constructor(
    readonly db: Sequelize,
    readonly transaction?: Transaction,
  ) {}
  rows<T extends object = Record<string, unknown>>(
    sql: string,
    ...bind: unknown[]
  ) {
    return this.db.query<T>(sql, {
      type: QueryTypes.SELECT,
      bind,
      transaction: this.transaction,
      logging: false,
    });
  }
  async one<T extends object = Record<string, unknown>>(
    sql: string,
    ...bind: unknown[]
  ) {
    return (await this.rows<T>(sql, ...bind))[0];
  }
  atomic<T>(work: (tx: Store) => Promise<T>) {
    return this.db.transaction((t) => work(new Store(this.db, t)));
  }
  async event(kind: string, actor?: string, ref?: string) {
    await this.rows(
      "INSERT INTO security_events(kind,actor_id,ref) VALUES($1,$2,$3) RETURNING id",
      kind,
      actor ?? null,
      ref ?? null,
    );
  }
}

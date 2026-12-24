import { ConflictError } from "../../shared/errors/http.js";
import type { EventRow } from "./repository.js";
import type { State } from "./schema.js";
export const transitions = {
  schedule: { from: ["DRAFT"], to: "SCHEDULED" },
  open: { from: ["SCHEDULED"], to: "OPEN" },
  pause: { from: ["OPEN"], to: "PAUSED" },
  resume: { from: ["PAUSED"], to: "OPEN" },
  close: { from: ["OPEN", "PAUSED", "SCHEDULED"], to: "SALES_CLOSED" },
  cancel: { from: ["DRAFT", "SCHEDULED", "OPEN", "PAUSED"], to: "CANCELLED" },
} as const;
export type Transition = keyof typeof transitions;
export type Command = Transition | "publish" | "unpublish" | "archive";
export function transition(
  row: EventRow,
  action: Command,
  at: Date,
  activity: boolean,
) {
  const conflict = () => {
    throw new ConflictError();
  };
  if (action === "archive") {
    if (!["DRAFT", "SALES_CLOSED", "CANCELLED"].includes(row.state)) conflict();
    return { archived_at: at, published: false };
  }
  if (action === "unpublish") return { published: false };
  if (action === "publish") {
    if (!row.ready || row.state === "CANCELLED") conflict();
    return { published: true };
  }
  const rule = transitions[action];
  const from: readonly State[] = rule.from;
  if (!from.includes(row.state)) conflict();
  const instant = at.toISOString();
  if (action === "cancel") {
    if (activity) conflict();
    return { state: rule.to, published: false };
  }
  if (
    action === "schedule" &&
    (!row.ready || !row.published || instant >= row.closesAt)
  )
    conflict();
  if (
    (action === "open" || action === "resume") &&
    (!row.visible || instant < row.opensAt || instant >= row.closesAt)
  )
    conflict();
  if (action === "pause" && instant >= row.closesAt) conflict();
  if (action === "close" && row.state === "SCHEDULED" && instant < row.closesAt)
    conflict();
  return { state: rule.to };
}

export function closingStep(
  state: string,
  command: "reconcile" | "freeze" | "draw" | "legacy" | "external",
) {
  const [from, to] = (
    {
      reconcile: ["SALES_CLOSED", "RECONCILING"],
      legacy: ["RECONCILING", "RECONCILING"],
      freeze: ["RECONCILING", "READY_TO_DRAW"],
      draw: ["READY_TO_DRAW", "COMPLETED"],
      external: ["READY_TO_DRAW", "READY_TO_DRAW"],
    } as const
  )[command];
  if (state !== from) throw new ConflictError();
  return to;
}

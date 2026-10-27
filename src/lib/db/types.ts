/**
 * The database executor accepted by Drizzle query builders. Both the `db`
 * client and the `tx` parameter of `db.transaction` satisfy it, so a service
 * function can run either standalone (with `db`) or inside a transaction the
 * caller owns (with `tx`).
 *
 * Derived from the app client's own types so a driver or schema change is
 * reflected here automatically.
 */
import type { db } from "./client";

type TransactionExecutor = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

export type DbExecutor = typeof db | TransactionExecutor;

/**
 * Start every task at the same tick so they genuinely overlap: each task is
 * held on a shared gate and released together, rather than being awaited one
 * after another. Without this a sequential run would satisfy the same
 * assertions and prove nothing.
 */
export async function concurrently(
  tasks: Array<() => Promise<unknown>>,
): Promise<Array<PromiseSettledResult<unknown>>> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const running = tasks.map(async (task) => {
    await gate;
    return task();
  });

  release();
  return Promise.allSettled(running);
}

export function fulfilledCount(
  results: Array<PromiseSettledResult<unknown>>,
): number {
  return results.filter((result) => result.status === "fulfilled").length;
}

export function firstRejection(
  results: Array<PromiseSettledResult<unknown>>,
): unknown {
  const rejected = results.find((result) => result.status === "rejected");
  return rejected && rejected.status === "rejected" ? rejected.reason : undefined;
}

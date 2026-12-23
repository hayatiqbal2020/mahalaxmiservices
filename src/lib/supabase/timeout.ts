// Limits on how long the site waits for the database. Without these, the
// Supabase client keeps retrying for about 30 seconds when it cannot connect.
export const DB_TIMEOUT_MS = 5000;

// fetch() that gives up after DB_TIMEOUT_MS. Used by every server-side client.
export const timedFetch: typeof fetch = (input, init) => {
  const limit = AbortSignal.timeout(DB_TIMEOUT_MS);
  return fetch(input, {
    ...init,
    signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit,
  });
};

// Resolves to null when the work (including any retries) takes too long.
export async function withDeadline<T>(work: PromiseLike<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), DB_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

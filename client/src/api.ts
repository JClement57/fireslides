export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
/** The server could not be reached, or something in front of it says it is down. */
export const isOffline = (e: unknown) => e instanceof HttpError && (e.status === 0 || e.status >= 502);

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + path, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new HttpError(0, 'Could not reach the server. Check your connection and try again.'); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new HttpError(res.status, data?.error ?? 'Something went wrong.');
  return data;
}

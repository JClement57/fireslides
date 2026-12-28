// The few parts of Cloudflare's runtime that worker.ts uses. Its full types clash with the browser's and Node's.
type SqlStorage = { exec(sql: string, ...args: any[]): { toArray(): Record<string, unknown>[] } };
type DurableObjectStorage = { sql: SqlStorage; transactionSync<T>(fn: () => T): T };
type DurableObjectState = { storage: DurableObjectStorage };
type DurableObjectNamespace = { idFromName(name: string): object; get(id: object): { fetch(r: Request): Promise<Response> } };
declare const WebSocketPair: new () => { 0: WebSocket; 1: WebSocket & { accept(): void } };
declare module 'cloudflare:workers' {
  export class DurableObject<E> { constructor(ctx: DurableObjectState, env: E); ctx: DurableObjectState; env: E; }
}
declare module 'cloudflare:node' { export function handleAsNodeRequest(port: number, r: Request): Promise<Response>; }

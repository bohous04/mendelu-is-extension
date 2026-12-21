// The channel between isplus.js and the native shell of the mobile app (mobile/BRIDGE.md).
// iOS registers a WKScriptMessageHandlerWithReply named `isplus`, whose postMessage returns a promise.
// Android registers a WebMessageListener named `isplusAndroid` (allowed origin https://is.mendelu.cz),
// which takes strings and answers on its onmessage with the request's id.

export type Reply = { ok: true; value?: unknown } | { ok: false; error: string };

type IosHandler = { postMessage(msg: unknown): Promise<Reply> };
type AndroidPort = { postMessage(msg: string): void; onmessage: ((ev: { data: string }) => void) | null };

/** Native refused or failed a request; the message comes from the native side. */
export class BridgeError extends Error {}

export type Transport = (op: string, args: Record<string, unknown>) => Promise<Reply>;

function iosTransport(handler: IosHandler): Transport {
  return (op, args) => handler.postMessage({ op, args });
}

function androidTransport(port: AndroidPort): Transport {
  const pending = new Map<number, (r: Reply) => void>();
  let next = 1;
  port.onmessage = (ev) => {
    const { id, ...reply } = JSON.parse(ev.data) as Reply & { id: number };
    pending.get(id)?.(reply as Reply);
    pending.delete(id);
  };
  return (op, args) =>
    new Promise((resolve) => {
      const id = next++;
      pending.set(id, resolve);
      port.postMessage(JSON.stringify({ id, op, args }));
    });
}

/** The native transport of this page, or undefined outside the app (tests, a plain browser). */
export function findTransport(w: any = globalThis): Transport | undefined {
  const ios = w.webkit?.messageHandlers?.isplus as IosHandler | undefined;
  if (ios) return iosTransport(ios);
  const android = w.isplusAndroid as AndroidPort | undefined;
  if (android) return androidTransport(android);
  return undefined;
}

export type Platform = 'ios' | 'android';

/** Which app's bridge this page has (same checks as findTransport), or undefined outside the app. */
export function transportPlatform(w: any = globalThis): Platform | undefined {
  if (w.webkit?.messageHandlers?.isplus) return 'ios';
  if (w.isplusAndroid) return 'android';
  return undefined;
}

/** Ops that only read or write the app's own store: the native side answers at once, so no answer is a fault.
 * The others wait on the network, a share sheet or a login window, as long as the student takes. */
const PROMPT_OPS = new Set(['storage.get', 'storage.set', 'storage.remove', 'demo.active']);
const PROMPT_MS = 30_000;

export function makeCall(transport: Transport) {
  return async <T>(op: string, args: Record<string, unknown> = {}): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = transport(op, args);
    // Without this a native side that drops a request leaves every tab on "Načítám…" for good.
    const r = PROMPT_OPS.has(op)
      ? await Promise.race([
          answer,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new BridgeError(`Aplikace neodpověděla na ${op}.`)), PROMPT_MS);
          }),
        ]).finally(() => clearTimeout(timer))
      : await answer;
    if (!r.ok) throw new BridgeError(r.error);
    return r.value as T;
  };
}

export type Call = ReturnType<typeof makeCall>;

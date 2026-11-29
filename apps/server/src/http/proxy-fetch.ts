import { EnvHttpProxyAgent, fetch as undiciFetch } from 'undici';

const hasProxy = () => Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy);
let agent: EnvHttpProxyAgent | undefined;

/** `fetch` that honours HTTPS_PROXY/NO_PROXY (Node's built-in fetch ignores them). */
export const proxyAwareFetch: typeof fetch = (input, init) => {
  if (!hasProxy()) return fetch(input, init);
  agent ??= new EnvHttpProxyAgent();
  return undiciFetch(input as Parameters<typeof undiciFetch>[0], {
    ...(init as Parameters<typeof undiciFetch>[1]),
    dispatcher: agent,
  }) as unknown as Promise<Response>;
};

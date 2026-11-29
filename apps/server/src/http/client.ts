import { EnvHttpProxyAgent, fetch as undiciFetch, type Dispatcher } from 'undici';
import { BlockedError, HttpStatusError, RobotsDisallowedError } from './errors';
import { isAllowed, parseRobots, type RobotsRules } from './robots';

export interface HttpResponse {
  status: number;
  url: string;
  headers: Headers;
  text: string;
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  /** Skip the robots.txt check (only for endpoints robots.txt does not cover, e.g. JSON APIs on another host). */
  skipRobots?: boolean;
  retries?: number;
  signal?: AbortSignal;
  /** 'manual' returns 3xx responses as-is instead of following them. */
  redirect?: 'follow' | 'manual';
}

/** Anything adapters need from the network; tests pass a fake. */
export interface Http {
  request(url: string, opts?: RequestOptions): Promise<HttpResponse>;
  text(url: string, opts?: RequestOptions): Promise<string>;
  json<T = unknown>(url: string, opts?: RequestOptions): Promise<T>;
}

export interface HttpClientOptions {
  userAgent: string;
  /** Minimum gap between two requests to the same host. */
  minDelayMs: number;
  /** Per-host overrides for sites with strict bot managers (e.g. Yad2). */
  hostDelayMs?: Record<string, number>;
  timeoutMs: number;
  respectRobots: boolean;
}

const CAPTCHA_HOSTS = /perfdrive\.com|shieldsquare|captcha-delivery\.com|px-captcha|perimeterx|hcaptcha\.com|recaptcha|challenges\.cloudflare\.com/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function detectBlock(status: number, headers: Headers, body: string): BlockedError | undefined {
  const head = body.slice(0, 6000);
  if (headers.get('cf-mitigated') === 'challenge' || /<title>Just a moment\.\.\.<\/title>|challenge-platform/i.test(head)) {
    return new BlockedError('challenge', 'Cloudflare challenge page (bot protection)');
  }
  if (/Attention Required! \| Cloudflare/i.test(head)) return new BlockedError('forbidden', 'Blocked by Cloudflare (IP reputation)');
  if (/perfdrive|shieldsquare|radware/i.test(head) && status !== 200) return new BlockedError('captcha', 'Radware bot manager captcha');
  if (/px-captcha|_pxCaptcha|perimeterx/i.test(head)) return new BlockedError('captcha', 'PerimeterX captcha');
  if (status === 429) return new BlockedError('rate_limited', 'HTTP 429 Too Many Requests');
  if (status === 403) return new BlockedError('forbidden', 'HTTP 403 Forbidden');
  return undefined;
}

export class HttpClient implements Http {
  private queues = new Map<string, Promise<unknown>>();
  private lastAt = new Map<string, number>();
  private robots = new Map<string, { rules: RobotsRules | null; at: number }>();
  private dispatcher?: Dispatcher;

  constructor(private readonly opts: HttpClientOptions) {
    if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy) {
      this.dispatcher = new EnvHttpProxyAgent();
    }
  }

  private schedule<T>(host: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(host) ?? Promise.resolve();
    const run = prev
      .catch(() => undefined)
      .then(async () => {
        const gap = this.opts.hostDelayMs?.[host] ?? this.opts.minDelayMs;
        const wait = (this.lastAt.get(host) ?? 0) + gap + Math.random() * 400 - Date.now();
        if (wait > 0) await sleep(wait);
        try {
          return await fn();
        } finally {
          this.lastAt.set(host, Date.now());
        }
      });
    this.queues.set(host, run);
    return run;
  }

  private async raw(url: string, opts: RequestOptions, redirect: 'manual' | 'follow' = 'manual') {
    const signals = [AbortSignal.timeout(this.opts.timeoutMs)];
    if (opts.signal) signals.push(opts.signal);
    const res = await undiciFetch(url, {
      method: opts.method ?? 'GET',
      body: opts.body,
      redirect,
      signal: AbortSignal.any(signals),
      dispatcher: this.dispatcher,
      headers: {
        'user-agent': this.opts.userAgent,
        'accept-language': 'he-IL,he;q=0.9,en;q=0.8',
        accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
        ...opts.headers,
      },
    });
    return res;
  }

  private async rulesFor(origin: string): Promise<RobotsRules | null> {
    const cached = this.robots.get(origin);
    if (cached && Date.now() - cached.at < 12 * 3600_000) return cached.rules;
    let rules: RobotsRules | null = null;
    try {
      const res = await this.schedule(new URL(origin).host, () => this.raw(`${origin}/robots.txt`, {}, 'follow'));
      if (res.ok) rules = parseRobots(await res.text(), this.opts.userAgent.split('/')[0] ?? 'FindDira');
      else await res.body?.cancel();
    } catch {
      rules = null; // unreachable robots.txt = no restrictions known
    }
    this.robots.set(origin, { rules, at: Date.now() });
    return rules;
  }

  async request(url: string, opts: RequestOptions = {}): Promise<HttpResponse> {
    let current = new URL(url);
    if (this.opts.respectRobots && !opts.skipRobots) {
      const rules = await this.rulesFor(current.origin);
      if (rules && !isAllowed(rules, current.pathname + current.search)) throw new RobotsDisallowedError(url);
    }
    const retries = opts.retries ?? 2;
    for (let attempt = 0; ; attempt++) {
      try {
        for (let hop = 0; hop < 5; hop++) {
          const target = current;
          const res = await this.schedule(target.host, () => this.raw(target.toString(), opts));
          if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            if (opts.redirect === 'manual') {
              await res.body?.cancel();
              return { status: res.status, url: target.toString(), headers: res.headers, text: '' };
            }
            await res.body?.cancel();
            if (!loc) throw new HttpStatusError(res.status, target.toString());
            const next = new URL(loc, target);
            if (CAPTCHA_HOSTS.test(next.host)) throw new BlockedError('captcha', `Redirected to a captcha (${next.host})`);
            current = next;
            continue;
          }
          const text = await res.text();
          const blocked = detectBlock(res.status, res.headers, text);
          if (blocked) throw blocked;
          if (res.status >= 500) throw new HttpStatusError(res.status, target.toString());
          return { status: res.status, url: target.toString(), headers: res.headers, text };
        }
        throw new Error(`Too many redirects for ${url}`);
      } catch (err) {
        const retryable =
          !(err instanceof BlockedError) &&
          !(err instanceof RobotsDisallowedError) &&
          !(err instanceof HttpStatusError && err.status < 500) &&
          !(opts.signal?.aborted ?? false);
        if (!retryable || attempt >= retries) throw err;
        await sleep(2000 * (attempt + 1) ** 2);
      }
    }
  }

  async text(url: string, opts?: RequestOptions): Promise<string> {
    const res = await this.request(url, opts);
    if (res.status >= 400) throw new HttpStatusError(res.status, url);
    return res.text;
  }

  async json<T = unknown>(url: string, opts: RequestOptions = {}): Promise<T> {
    const res = await this.request(url, { ...opts, headers: { accept: 'application/json', ...opts.headers } });
    if (res.status >= 400) throw new HttpStatusError(res.status, url);
    try {
      return JSON.parse(res.text) as T;
    } catch {
      const blocked = detectBlock(403, res.headers, res.text);
      if (blocked) throw blocked;
      throw new Error(`Expected JSON from ${url}, got: ${res.text.slice(0, 120)}`);
    }
  }
}

/**
 * A local stand-in for Dorit's MCP server (https://mcp.dorit.bot/mcp) for tests: the same OAuth
 * surface observed live (protected-resource + authorization-server metadata, dynamic client
 * registration, S256 PKCE, refresh tokens) and two tools with Dorit's input names. Tool OUTPUT
 * shapes are synthetic: Dorit's could not be observed without an active subscription.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

export interface MockDoritState {
  access: boolean;
  tokens: Set<string>;
  registrations: number;
  refreshes: number;
  calls: Array<{ name: string; args: Record<string, unknown> }>;
  codes: Map<string, { challenge: string | null; redirect: string | null }>;
}

export interface MockDorit {
  url: string;
  mcpUrl: string;
  state: MockDoritState;
  close(): Promise<void>;
}

export const SEARCH_RESULT = {
  resolved: { cities: ['tel-aviv'] },
  page: 1,
  listings: [
    {
      id: 101,
      url: 'https://dorit.bot/apartment/101',
      price: 7200,
      rooms: 3,
      sqm: 70,
      floor: 2,
      city: 'תל אביב',
      neighborhood: 'פלורנטין',
      street: 'ויטל',
      house_number: '5',
      features: { balcony: true, elevator: false, no_brokerage: true },
      posted_at: '2026-11-28T09:00:00Z',
      source: 'facebook_group',
    },
    {
      id: 102,
      url: 'https://dorit.bot/apartment/102',
      price: 9800,
      rooms: 4,
      city: { name: 'תל אביב', slug: 'tel-aviv' },
      neighborhood: { name: 'הצפון הישן' },
      features: ['parking', 'security_room'],
      photo: 'https://cdn.dorit.example/102.jpg',
    },
  ],
};

const LISTING_101 = {
  ...SEARCH_RESULT.listings[0],
  description: 'דירת 3 חדרים מוארת בפלורנטין עם מרפסת שמש, ללא תיווך.',
  photos: ['https://cdn.dorit.example/101-1.jpg', { url: 'https://cdn.dorit.example/101-2.jpg' }],
  entrance_month: '2027-01',
};

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
  });
}

export async function startMockDorit(): Promise<MockDorit> {
  const state: MockDoritState = { access: true, tokens: new Set(), registrations: 0, refreshes: 0, calls: [], codes: new Map() };
  let base = '';
  const json = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', base);
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return json(res, 200, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['read'], bearer_methods_supported: ['header'] });
    }
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return json(res, 200, {
        issuer: base,
        authorization_endpoint: `${base}/oauth/authorize`,
        token_endpoint: `${base}/oauth/token`,
        registration_endpoint: `${base}/oauth/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        scopes_supported: ['read'],
      });
    }
    if (url.pathname === '/oauth/register' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req)) as Record<string, unknown>;
      state.registrations++;
      return json(res, 201, { ...body, client_id: `client-${state.registrations}`, client_id_issued_at: Math.floor(Date.now() / 1000) });
    }
    if (url.pathname === '/oauth/authorize') {
      // Stands in for the user approving the connection on WhatsApp.
      const code = crypto.randomBytes(8).toString('hex');
      state.codes.set(code, { challenge: url.searchParams.get('code_challenge'), redirect: url.searchParams.get('redirect_uri') });
      const back = new URL(url.searchParams.get('redirect_uri') ?? '');
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state') ?? '');
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === '/oauth/token' && req.method === 'POST') {
      const p = new URLSearchParams(await readBody(req));
      if (p.get('grant_type') === 'authorization_code') {
        const entry = state.codes.get(p.get('code') ?? '');
        const challenge = crypto.createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url');
        if (!entry || entry.challenge !== challenge || entry.redirect !== p.get('redirect_uri')) return json(res, 400, { error: 'invalid_grant' });
        state.codes.delete(p.get('code') ?? '');
      } else if (p.get('grant_type') === 'refresh_token') {
        if (p.get('refresh_token') !== 'refresh-1') return json(res, 400, { error: 'invalid_grant' });
        state.refreshes++;
      } else return json(res, 400, { error: 'unsupported_grant_type' });
      const token = `tok-${crypto.randomBytes(6).toString('hex')}`;
      state.tokens.add(token);
      return json(res, 200, { access_token: token, token_type: 'Bearer', expires_in: 3600, refresh_token: 'refresh-1', scope: 'read' });
    }
    if (url.pathname === '/mcp') {
      const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
      if (!state.tokens.has(bearer)) {
        return json(res, 401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });
      }
      const mcp = new McpServer({ name: 'mock-dorit', version: '1.0.0' });
      const meta = { context: z.string(), llm_model: z.string() };
      mcp.registerTool(
        'search_listings',
        {
          inputSchema: {
            ...meta,
            cities: z.array(z.string()).optional(),
            transaction_type: z.enum(['rent', 'sale']).optional(),
            page: z.number().optional(),
            page_size: z.number().optional(),
            sort: z.string().optional(),
            min_price: z.number().optional(),
            max_price: z.number().optional(),
            min_rooms: z.number().optional(),
            max_rooms: z.number().optional(),
          },
        },
        async (args) => {
          state.calls.push({ name: 'search_listings', args });
          if (!state.access) {
            return {
              isError: true,
              content: [{ type: 'text', text: JSON.stringify({ error: 'access_required', message: 'This Dorit account’s free trial ended.', renew_url: 'https://dorit.example/pay' }) }],
            };
          }
          return { content: [{ type: 'text', text: JSON.stringify(SEARCH_RESULT) }] };
        },
      );
      mcp.registerTool('get_listing', { inputSchema: { ...meta, listing_id: z.number() } }, async (args) => {
        state.calls.push({ name: 'get_listing', args });
        const body = args.listing_id === 101 ? LISTING_101 : { id: args.listing_id, status: 'taken_down' };
        return { content: [{ type: 'text', text: JSON.stringify(body) }] };
      });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => {
        void transport.close();
        void mcp.close();
      });
      await mcp.connect(transport);
      const raw = req.method === 'POST' ? await readBody(req) : '';
      await transport.handleRequest(req, res, raw ? JSON.parse(raw) : undefined);
      return;
    }
    json(res, 404, { error: 'not_found' });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: base,
    mcpUrl: `${base}/mcp`,
    state,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

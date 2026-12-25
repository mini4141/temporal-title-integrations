import type { FastifyRequest } from 'fastify';
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from 'jose';

export type Role = 'admin' | 'reviewer';
export interface Principal {
  tenant: string;
  role: Role;
  name: string;
  expiresAt: number;
}
declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal;
  }
}
export interface OidcConfig {
  issuer: string;
  audience: string;
  keys: JWTVerifyGetKey;
}

export const remoteKeys = (url: string) => createRemoteJWKSet(new URL(url));

export class HttpError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * The identity provider puts app roles such as "harbor.reviewer" into the token, so tenant and role come from
 * one signed claim. Keycloak and Entra ID issue the same claim.
 */
export async function authenticate(req: FastifyRequest, oidc: OidcConfig): Promise<Principal> {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  if (!token) throw new HttpError(401, 'bearer token required');
  const { payload } = await jwtVerify(token, oidc.keys, {
    issuer: oidc.issuer,
    audience: oidc.audience,
    algorithms: ['RS256'],
    requiredClaims: ['exp'],
  }).catch((err) => {
    throw new HttpError(401, `invalid token: ${err.code ?? 'unreadable'}`);
  });
  const roles = Array.isArray(payload.roles) ? payload.roles : [];
  const match = roles.map((r) => /^([a-z]+)\.(admin|reviewer)$/.exec(String(r))).find(Boolean);
  if (!match) throw new HttpError(403, 'no tenant role in the token');
  return {
    tenant: match[1] as string,
    role: match[2] as Role,
    // Entra ID puts no name into the token of a service client.
    name: String(payload.preferred_username ?? payload.name ?? `client ${String(payload.azp).slice(0, 8)}`),
    expiresAt: (payload.exp as number) * 1000,
  };
}

export async function requireAdmin(req: FastifyRequest): Promise<void> {
  if (req.principal.role !== 'admin') throw new HttpError(403, 'admin role required');
}

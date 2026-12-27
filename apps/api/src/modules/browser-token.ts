import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const payloadSchema = z.object({
  v: z.literal(1),
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  iat: z.number().int(),
  exp: z.number().int(),
});
export type BrowserIdentity = z.infer<typeof payloadSchema>;
export const BROWSER_TOKEN_TTL_SECONDS = 15 * 60;

function signingSecret(): string {
  const secret = process.env.BROWSER_TOKEN_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32)
    throw new Error('BROWSER_TOKEN_SECRET must contain at least 32 bytes');
  return secret;
}

function signature(body: string): Buffer {
  return createHmac('sha256', signingSecret()).update(body).digest();
}

export function issueBrowserToken(tenantId: string, userId: string) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + BROWSER_TOKEN_TTL_SECONDS;
  const body = Buffer.from(
    JSON.stringify({ v: 1, tenantId, userId, iat: now, exp }),
  ).toString('base64url');
  return {
    token: `${body}.${signature(body).toString('base64url')}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyBrowserToken(token: string): BrowserIdentity | null {
  const pieces = token.split('.');
  if (pieces.length !== 2 || !pieces[0] || !pieces[1]) return null;
  try {
    const expected = signature(pieces[0]);
    const supplied = Buffer.from(pieces[1], 'base64url');
    if (
      expected.length !== supplied.length ||
      !timingSafeEqual(expected, supplied)
    )
      return null;
    const parsed = payloadSchema.safeParse(
      JSON.parse(Buffer.from(pieces[0], 'base64url').toString('utf8')),
    );
    if (!parsed.success) return null;
    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.data.iat > now ||
      parsed.data.exp <= now ||
      parsed.data.exp - parsed.data.iat > BROWSER_TOKEN_TTL_SECONDS
    )
      return null;
    return parsed.data;
  } catch {
    return null;
  }
}

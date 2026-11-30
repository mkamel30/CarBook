import { NextRequest, NextResponse } from 'next/server';
import {
  WEB_SESSION_TTL_DAYS,
  isSecureChannel,
  readBearerToken,
  renewSessionToken,
} from '@/services/auth';
import { buildRateLimitResponse, getClientIp, sessionRenewLimiter } from '@/services/rateLimit';
import { mobilePreflight, withMobileCors } from '@/services/mobileCors';

// -----------------------------------------------------------------------------
// Durable login for the bundled app ("logged-in user is always logged out").
//
// The session JWT is absolute: /api/auth/token-login mints 7 days from the moment
// of the Google login and nothing extended it, so an app opened every single day
// still fell back to a sign-in prompt on day 8. This endpoint rotates a LIVE
// credential into a fresh one, so the practical rule becomes "seven days since you
// last opened the app" while a stolen token keeps exactly the blast radius it
// always had: at most WEB_SESSION_TTL_DAYS, and revoked on logout like any other.
//
// Contract: POST (cookie or `Authorization: Bearer`) ->
//   200 {success, token, expiresAt, user} | 401 {success:false,error}
//   * https-only, the same rule as token-login: over cleartext the JWT would be
//     capturable in flight, so a real host gets 403 rather than a weaker session;
//   * `Cache-Control: no-store`, and the spent credential is denied after a short
//     in-flight grace (RENEW_GRACE_SECONDS), so replaying it stops working instead
//     of quietly leaving two live sessions;
//   * expired, guest and pre-T6 jti-less credentials are refused — renewal is not
//     a way back in.
// -----------------------------------------------------------------------------

function credentialOf(req: NextRequest): { token: string | null; fromCookie: boolean } {
  // The bearer is the app's transport, the cookie the browser's. Never read a
  // token from the query string: that is how credentials land in access logs.
  const bearer = readBearerToken(req);
  if (bearer) return { token: bearer, fromCookie: false };
  const cookie = req.cookies.get('carbook_session')?.value ?? null;
  return { token: cookie, fromCookie: cookie !== null };
}

async function POSTHandler(req: NextRequest) {
  const limited = await sessionRenewLimiter.check(getClientIp(req));
  if (!limited.allowed) return buildRateLimitResponse(limited);

  if (!isSecureChannel(req)) {
    return NextResponse.json({ success: false, error: 'insecure_transport' }, { status: 403 });
  }

  const { token, fromCookie } = credentialOf(req);
  if (!token) {
    return NextResponse.json({ success: false, error: 'no_credential' }, { status: 401 });
  }

  const renewed = await renewSessionToken(token);
  if (!renewed) {
    // One shape covers expired, revoked, guest and forged: nothing here may say
    // which check failed, and the client's action is the same either way.
    return NextResponse.json({ success: false, error: 'not_renewable' }, { status: 401 });
  }

  const response = NextResponse.json(
    {
      success: true,
      token: renewed.token,
      expiresAt: renewed.expiresAt,
      user: {
        id: renewed.user.id,
        email: renewed.user.email,
        name: renewed.user.name,
        picture: renewed.user.picture,
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );

  // A browser session renews through its cookie jar too, so the web app gets the
  // same sliding lifetime under the same rule. Only when the CALLER authenticated
  // with a cookie: a request carrying both transports must not have its browser
  // cookie repointed at the bearer's identity.
  if (fromCookie) {
    response.cookies.set('carbook_session', renewed.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: WEB_SESSION_TTL_DAYS * 24 * 60 * 60,
    });
  }
  return response;
}

export const POST = withMobileCors(POSTHandler);
export const OPTIONS = mobilePreflight;

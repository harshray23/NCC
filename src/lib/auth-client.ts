'use client';

import { Auth, signOut } from 'firebase/auth';

/**
 * Exchanges a client Firebase ID token for a server-minted, HTTP-only session cookie.
 */
export async function createSession(idToken: string): Promise<{ success: boolean; role?: string; error?: string }> {
  try {
    const response = await fetch('/api/auth/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ idToken }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return {
        success: false,
        error: data.error || `HTTP error ${response.status} during session creation`,
      };
    }

    return {
      success: true,
      role: data.role,
    };
  } catch (error: any) {
    console.error('CREATE_SESSION_NETWORK_ERROR:', error);
    return {
      success: false,
      error: error.message || 'Network error encountered while establishing session.',
    };
  }
}

/**
 * Requests the server to revoke active refresh tokens and delete the HTTP-only session cookie.
 */
export async function destroySession(): Promise<boolean> {
  try {
    const response = await fetch('/api/auth/session', {
      method: 'DELETE',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    return response.ok;
  } catch (error) {
    console.error('DESTROY_SESSION_NETWORK_ERROR:', error);
    return false;
  }
}

/**
 * Purges any legacy JavaScript-accessible cookie from document.cookie.
 */
export function clearLegacySessionCookie(): void {
  if (typeof document === 'undefined') return;
  document.cookie = '__session=; path=/; max-age=0; samesite=lax';
}

/**
 * Backward compatibility alias for clearLegacySessionCookie.
 */
export function clearSessionCookie(): void {
  clearLegacySessionCookie();
}

/**
 * @deprecated Legacy client cookie method.
 * Sessions must be established via createSession(idToken) to enforce HTTP-only flags.
 */
export function setSessionCookie(idToken: string): void {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      'DEPRECATION WARNING: setSessionCookie() is deprecated. Use createSession() for server-managed HTTP-only sessions.'
    );
  }
}

/**
 * Executes a complete, genuine session termination:
 * 1. Invokes the server session revocation endpoint (clears HttpOnly cookie & revokes refresh tokens)
 * 2. Purges any residual client-accessible cookies
 * 3. Signs out of Firebase Client Authentication
 * 4. Navigates cleanly to the landing page
 */
export async function executeLogout(auth: Auth | null, onComplete?: () => void): Promise<void> {
  try {
    // 1. Invalidate server session and cookie
    await destroySession();
  } catch (error) {
    console.error('SERVER_SESSION_LOGOUT_ERROR:', error);
  }

  // 2. Clear any legacy client-accessible cookie
  clearLegacySessionCookie();

  try {
    // 3. Terminate Firebase Client Authentication state
    if (auth) {
      await signOut(auth);
    }
  } catch (error) {
    console.error('FIREBASE_SIGNOUT_ERROR:', error);
  } finally {
    // 4. Navigate or invoke callback
    if (onComplete) {
      onComplete();
    } else if (typeof window !== 'undefined') {
      window.location.href = '/landing';
    }
  }
}

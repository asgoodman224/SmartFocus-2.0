import { API_BASE_URL } from './config';

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

/** Sent as `Authorization: Bearer <token>` on every request. Set by AuthProvider. */
export function setAuthToken(token: string | null) {
  authToken = token;
}

/** Called when the API rejects the token (expired or signed out elsewhere). */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

/**
 * Minimal JSON fetch wrapper for the SmartFocus API. Converts network
 * failures and non-2xx responses into `ApiError` with a user-readable message.
 */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError('Unable to reach SmartFocus. Check your connection and try again.', 0);
  }

  if (!response.ok) {
    // The API returns errors as { "detail": "..." }.
    const body = await response.json().catch(() => null);
    const detail =
      typeof body?.detail === 'string' ? body.detail : 'Something went wrong. Please try again.';
    // A 401 from sign-in means a wrong password, not an expired session.
    if (response.status === 401 && authToken && !path.startsWith('/v1/auth/')) {
      onUnauthorized?.();
    }
    throw new ApiError(detail, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

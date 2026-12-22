import { ApiError } from "../apiFetch";

const COUPON_MESSAGE =
  /^(?:coupon is no longer valid(?: or has reached its usage limit)?|coupon or account no longer available|invalid coupon code|you have already redeemed this coupon|this coupon (?:has expired|has no valid free days|has reached its usage limit|is no longer active|is not yet valid|type cannot be redeemed here))\.?$/i;

const normalise = (message: string): string =>
  message
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!]$/, "")
    .toLowerCase();

const USER_FACING_MESSAGES = new Set(
  [
    "Authentication token has expired",
    "Custom voices are available on premium plans only",
    "Email already exists",
    "Email already in use",
    "Email not verified",
    "Email not verified. Please check your inbox",
    "Free users cannot change their voice after selecting one. Upgrade to premium to unlock all voices",
    "Incorrect PIN",
    "Incorrect PIN or no PIN set",
    "Invalid OTP",
    "Invalid OTP or PIN mismatch",
    "Invalid credentials",
    "Invalid email format",
    "Invalid email or password",
    "Invalid email, try again",
    "Invalid or expired OTP",
    "Invalid or expired guest session",
    "Invalid or expired token",
    "Invalid password",
    "Invalid password reset link",
    "Invalid reset token",
    "Invalid verification token",
    "New PIN and confirmation do not match",
    "New PIN cannot be the same as old PIN",
    "OTP has expired. Please request a new one",
    "OTP is required",
    "OTP must be exactly 6 digits",
    "PIN must be exactly 6 digits",
    "Password is too long (max 32 characters)",
    "Password must be at least 8 characters long and contain at least 1 uppercase letter, 1 lowercase letter, 1 number, and 1 symbol",
    "Reset token has expired",
    "Reset token is required",
    "Session invalid or expired",
    "Story limit reached",
    "Story limit reached. Upgrade to premium for unlimited access",
    "The verification code has expired",
    "Too many requests",
    "Too many requests. Please wait a moment and try again",
    "Unauthorized - invalid or expired guest session",
    "Upgrade to premium to switch voices",
    "User with this email already exists",
    "You do not have access to this voice. Upgrade to premium to unlock all voices",
    "You have reached your story limit. Sign up to continue reading",
    "You have reached your story limit. Upgrade to premium for unlimited stories",
    "You have used all your free stories",
    "You've already selected a voice. Upgrade to premium to switch voices",
    "You've made too many requests. Please wait a moment and try again",
    "You've made too many requests. Please wait a moment and try again, or upgrade to premium for higher limits",
    "Your subscription has expired",
  ].map(normalise)
);

const USER_FACING_SHAPES: RegExp[] = [
  /^[a-z][a-zA-Z]{0,30} must be (?:longer|shorter) than or equal to \d{1,4} characters$/,
  /^[a-z][a-zA-Z]{0,30} must be an email$/,
  /^[a-z][a-zA-Z]{0,30} should not be empty$/,
  /^[a-z][a-zA-Z]{0,30} must be a string$/,
  /^Premium subscription required for [a-z]{1,20}(?: [a-z]{1,20}){0,4}$/,
  COUPON_MESSAGE,
];

const INTERNAL_MARKERS: RegExp[] = [
  /\n/, // multi-line: a stack trace or a dump, never UI copy
  /\b(database|sql|postgres|prisma|redis|mongo|sequelize)\b/i,
  /\b(exception|stacktrace|stack trace|econnrefused|etimedout|enotfound)\b/i,
  /\bat\s+\w+[.(]/, // "at Object.foo (" — a stack frame
  /\w+error:/i, // "TypeError:", "Database error:", "AxiosError:"
  /\b(null|undefined|NaN)\b/,
  /https?:\/\//i, // internal URLs and provider endpoints
  /[{}[\]]/, // JSON or object fragments
  /\/(usr|home|var|app|src|node_modules)\//, // filesystem paths
];

/** Longest plausible sentence of user-facing copy. Beyond this it is a dump. */
const MAX_USER_FACING_LENGTH = 200;

const looksUserFacing = (message: string): boolean =>
  message.length <= MAX_USER_FACING_LENGTH &&
  !INTERNAL_MARKERS.some((p) => p.test(message));

const isSafeToShow = (message: string): boolean =>
  looksUserFacing(message) &&
  (USER_FACING_MESSAGES.has(normalise(message)) ||
    USER_FACING_SHAPES.some((p) => p.test(message)));

/** Copy shown when we will not pass the server's own wording through. */
const STATUS_COPY: { test: (status: number) => boolean; copy: string }[] = [
  {
    test: (s) => s === 401 || s === 403,
    copy: "You don't have access to this. Try signing in again.",
  },
  {
    test: (s) => s === 404,
    copy: "We couldn't find that. It may have been removed.",
  },
  {
    test: (s) => s === 429,
    copy: "Too many requests. Please wait a moment and try again.",
  },
  {
    test: (s) => s >= 500,
    copy: "Something went wrong on our end. Please try again shortly.",
  },
  {
    test: (s) => s >= 400,
    copy: "That didn't work. Please check your details and try again.",
  },
];

const GENERIC = "Something went wrong. Please try again.";
export const SESSION_EXPIRED_MESSAGE =
  "Your session has expired. Please log in again.";
const TRANSIENT_AUTH =
  "We couldn't confirm you're signed in. Please try again.";
const OFFLINE =
  "You appear to be offline. Check your connection and try again.";

const APPLICATION_COPY = new Set([
  GENERIC,
  SESSION_EXPIRED_MESSAGE,
  TRANSIENT_AUTH,
  OFFLINE,
  ...STATUS_COPY.map((entry) => entry.copy),
]);

/**
 * Transport failures only — the cases where the request never reached a
 * server, so "check your connection" is actually the right instruction.
 *
 * The strings here are the ones this app can actually produce. The global
 * `fetch` on native is expo/fetch (`expo/src/winter/runtime.native.ts`
 * installs it unless `EXPO_PUBLIC_USE_RN_FETCH` is "1" or "true", which
 * nothing in this repo sets; `utils/utils.tsx` has a separate note about the
 * same substitution), and its `FetchError`
 * prefixes the native description with "fetch failed: "
 * (`expo/src/winter/fetch/FetchErrors.ts`). That prefix is what actually
 * catches a transport failure today; the NSURLError/OkHttp phrasings below are
 * defensive, for native modules that report a description without going
 * through expo/fetch. Only "Network request failed" and "Network request timed
 * out" come from React Native's own fetch polyfill (whatwg-fetch), which is in
 * play if expo/fetch is ever disabled — and note it discards the native
 * description, so those two fixed strings are all it can ever produce.
 *
 * A bare /timeout/ used to be here and was wrong: an HTTP 504 carries the body
 * "Gateway Timeout", and the server timing out upstream is not the user's
 * connection. Telling a parent to check their wifi for our outage sends them
 * off to fix something that is not broken. A bare /timed out/ would be wrong
 * for the same reason ("Coupon lookup timed out after 30s in CouponService" is
 * ours), so only connection-scoped phrasings are matched, plus a message that
 * is nothing but the word "timeout" — a socket timeout, never something a
 * human wrote for a parent.
 *
 * It is only tested against a fetch rejection found in the cause chain: an
 * `Error` subclass such as `TypeError` or expo's `FetchError`, never a plain
 * `Error`, an `ApiError` or a bare string, which can all carry server text. It is checked
 * before `INTERNAL_MARKERS` and the allowlist, so it has to stay narrow and
 * phrase-shaped. Deliberately NOT here:
 * - a bare /network error/ — apiFetch's copy for an unmapped status is
 *   "An unexpected network error occurred", which is ours, standing in for a
 *   server response rather than describing the device;
 * - `ECONNREFUSED`/`ETIMEDOUT`-style errnos and "failed to connect to X" —
 *   those read the same whether it was the phone or the SERVER that could not
 *   reach a host ("Failed to connect to Redis ... ECONNREFUSED");
 * - a bare /\boffline\b/ — a sentence can mention offline reading without
 *   being about connectivity.
 *
 * Known imprecisions, accepted. A client-side abort is reported as offline
 * (`AuthContext`'s AbortController timeouts: expo/fetch reports a signal that
 * was already aborted as "fetch failed: The operation was aborted.", and a
 * mid-flight cancellation as the native description, both behind the same
 * prefix). A request we gave up on is close enough to a connection problem
 * from the user's point of view.
 */
const OFFLINE_PATTERN =
  /fetch failed|network request (?:failed|timed out)|connection appears to be offline|network connection was lost|unable to resolve host|no address associated with hostname|specified hostname could not be found|could not connect to the server|the request timed out|(?:connect|read|socket|handshake) timed out|network is unreachable|no internet connection|^timeout$/i;

/**
 * Converts any thrown value into copy safe to render in the UI.
 *
 * Server messages are only surfaced when they are in `USER_FACING_MESSAGES`;
 * everything else becomes status-appropriate copy of our own. The original
 * message is still available on the error for logging and Sentry — this only
 * governs what a user reads.
 */
const MAX_CAUSE_DEPTH = 5;

const isTransportError = (err: Error): boolean =>
  Object.getPrototypeOf(err) !== Error.prototype &&
  OFFLINE_PATTERN.test(err.message);

const isOfflineError = (err: unknown): boolean => {
  let current = err;
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error) || current instanceof ApiError)
      return false;
    if (isTransportError(current)) return true;
    current = current.cause;
  }
  return false;
};

const findApiError = (err: unknown): ApiError | undefined => {
  let current = err;
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH; depth++) {
    if (current instanceof ApiError) return current;
    if (!(current instanceof Error)) return undefined;
    current = current.cause;
  }
  return undefined;
};

export class UserFacingError extends Error {}

export const getUserFacingError = (
  thrown: unknown,
  fallback: string = GENERIC
): string => {
  if (thrown instanceof UserFacingError) return thrown.message;
  const err = findApiError(thrown) ?? thrown;
  if (isOfflineError(err)) return OFFLINE;

  if (err instanceof ApiError) {
    if (err.transientAuth) return TRANSIENT_AUTH;
    const serverMessage = err.message?.trim();
    if (serverMessage && isSafeToShow(serverMessage)) {
      return serverMessage;
    }
    const match = STATUS_COPY.find((entry) => entry.test(err.status));
    return match ? match.copy : GENERIC;
  }

  // Non-ApiError: a message we produced ourselves is usually already friendly,
  // but we cannot distinguish it from a leaked internal, so allowlist it too.
  const message = err instanceof Error ? err.message?.trim() : "";
  if (message && isSafeToShow(message)) {
    return message;
  }
  return fallback;
};

/**
 * Sanitises a message taken from a response body (an auth reply, a failed
 * job's `error`) for display. A caught error goes to `getUserFacingError`
 * instead: a bare string cannot say whether it came from a transport failure,
 * so this never reports the device as offline. Copy this module produced
 * passes through unchanged.
 */
export const sanitizeUserFacingMessage = (
  // `unknown` rather than `string`: several callers pass a field taken
  // straight off a JSON body (GenerationProgressScreen sanitises the polled
  // job's `error`, useBatchStoryAudio the batch poll's, AuthContext the
  // auth responses' `message`), so the static type is a promise the backend
  // makes, not one it keeps. An
  // object-valued `error` used to reach `.trim()` and throw mid-render, taking
  // the screen down in the one situation — a failed job — where the user most
  // needs to be told something.
  message?: unknown,
  fallback: string = GENERIC
): string => {
  const trimmed = typeof message === "string" ? message.trim() : undefined;
  if (!trimmed) return fallback;
  if (APPLICATION_COPY.has(trimmed) || isSafeToShow(trimmed)) return trimmed;
  return fallback;
};

export const sanitizeCouponMessage = (
  thrown: unknown,
  fallback: string
): string => {
  const apiError = findApiError(thrown);
  const source = apiError ?? thrown;
  const message =
    source instanceof Error ? source.message : (source as unknown);
  if (isOfflineError(source)) return OFFLINE;
  const trimmed = typeof message === "string" ? message.trim() : undefined;
  if (!trimmed) return fallback;
  return COUPON_MESSAGE.test(trimmed) ? trimmed : fallback;
};

export default getUserFacingError;

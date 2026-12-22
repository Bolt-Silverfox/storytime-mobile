// errorMessages imports ApiError from apiFetch, which reaches native storage
// modules that do not exist under jest-expo. Stub them; none are exercised here.
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  multiRemove: jest.fn(),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { ApiError } from "../apiFetch";
import {
  SESSION_EXPIRED_MESSAGE,
  getUserFacingError,
  sanitizeCouponMessage,
  sanitizeUserFacingMessage,
} from "./errorMessages";

const GENERIC = "Something went wrong. Please try again.";
class FetchError extends Error {
  constructor(message: string) {
    super(`fetch failed: ${message}`);
  }
}

const OFFLINE =
  "You appear to be offline. Check your connection and try again.";

const PRESERVED_MESSAGES = [
  "Authentication token has expired",
  "Custom voices are available on premium plans only.",
  "Email already exists",
  "Email already in use",
  "Email not verified",
  "Email not verified. Please check your inbox.",
  "Free users cannot change their voice after selecting one. Upgrade to premium to unlock all voices.",
  "Incorrect PIN",
  "Incorrect PIN or no PIN set",
  "Invalid OTP",
  "Invalid OTP or PIN mismatch",
  "Invalid credentials",
  "invalid credentials",
  "Invalid email format",
  "Invalid email or password",
  "invalid email, try again",
  "Invalid or expired OTP",
  "Invalid or expired guest session",
  "Invalid or expired token",
  "Invalid password",
  "Invalid password reset link",
  "Invalid reset token",
  "Invalid verification token",
  "New PIN and confirmation do not match",
  "New PIN cannot be the same as old PIN",
  "OTP has expired. Please request a new one.",
  "OTP is required",
  "OTP must be exactly 6 digits",
  "PIN must be exactly 6 digits",
  "Password is too long (max 32 characters)",
  "Password must be at least 8 characters long and contain at least 1 uppercase letter, 1 lowercase letter, 1 number, and 1 symbol",
  "Reset token has expired",
  "Reset token is required",
  "Session invalid or expired",
  "Story limit reached",
  "Story limit reached. Upgrade to premium for unlimited access.",
  "The verification code has expired",
  "Too Many Requests",
  "Too many requests",
  "Too many requests. Please wait a moment and try again.",
  "Unauthorized - invalid or expired guest session",
  "Upgrade to premium to switch voices",
  "User with this email already exists",
  "You do not have access to this voice. Upgrade to premium to unlock all voices.",
  "You have reached your story limit. Sign up to continue reading!",
  "You have reached your story limit. Upgrade to premium for unlimited stories!",
  "You have used all your free stories",
  "You've already selected a voice. Upgrade to premium to switch voices.",
  "You\u2019ve made too many requests. Please wait a moment and try again.",
  "You\u2019ve made too many requests. Please wait a moment and try again, or upgrade to premium for higher limits.",
  "Your subscription has expired",
  "password must be longer than or equal to 8 characters",
  "fullName must be shorter than or equal to 100 characters",
  "email must be an email",
  "email should not be empty",
  "fullName must be a string",
  "Premium subscription required for custom voices",
  "Invalid coupon code",
  "Coupon is no longer valid",
  "Coupon is no longer valid or has reached its usage limit",
  "Coupon or account no longer available",
  "This coupon has expired",
  "This coupon has no valid free days",
  "This coupon has reached its usage limit",
  "This coupon is no longer active",
  "This coupon is not yet valid",
  "This coupon type cannot be redeemed here",
  "You have already redeemed this coupon",
];

describe("sanitizeUserFacingMessage", () => {
  it("passes this module's session-expired copy through verbatim", () => {
    expect(sanitizeUserFacingMessage(SESSION_EXPIRED_MESSAGE, "nope")).toBe(
      "Your session has expired. Please log in again."
    );
  });

  it.each(PRESERVED_MESSAGES)("passes %j through verbatim", (message) => {
    expect(sanitizeUserFacingMessage(message)).toBe(message);
    expect(getUserFacingError(new ApiError(message, 400))).toBe(message);
  });

  it.each([
    "Invalid password hash for user 123",
    "Token expired for tenant 9",
    "Coupon code has expired for tenant 9",
    "invalid credentials for user 42",
    "Incorrect PIN for account 7f3a",
    "Story limit reached for shard 3",
    "Your subscription has expired: row 9 missing",
    "password must be longer than or equal to 8 characters; dump follows",
  ])("rejects %j", (message) => {
    expect(sanitizeUserFacingMessage(message)).toBe(GENERIC);
  });

  it("replaces messages that match nothing in the allowlist", () => {
    expect(sanitizeUserFacingMessage("Missing x-api-key header")).toBe(GENERIC);
  });

  // Regression guards. Earlier drafts of the coupon patterns required only a
  // generic failure word near the noun, or allowed an arbitrary character gap
  // between them. Both let internal text through verbatim; these are the
  // strings that slipped past one draft or another.
  it("does not let coupon plumbing failures through", () => {
    for (const plumbing of [
      "Failed to fetch coupon from Stripe: 500",
      "coupon service unavailable",
      "Coupon lookup timed out after 30s in CouponService",
      "Coupon lookup failed: invalid response from Stripe",
      "Failed to apply coupon, invalid gateway response from provider acct_1H2x",
      "Stripe coupon webhook signature invalid for merchant acct_1234",
      "Coupon not found for id cpn_9f3a in tenant 42",
      "promo code cache expired, falling back to origin",
      "Coupon table row not found in shard 3 after retry, invalid state",
      "Failed to apply coupon: upstream billing service is no longer available",
      "Coupon sync failed: Stripe entitlement row is invalid",
      "Invalid coupon code mapping in internal ledger shard 7 for user 9f2a",
      "Invalid coupon code for shard 7 in ledger",
      "Coupon entitlement replica is no longer available in region eu-west-1",
      // The connector-set gap is what separates these from the real messages.
      "coupon cache has expired for tenant 9, refetching from origin",
      "Coupon shard has expired connection to replica 4",
      "Coupon row is invalid",
      // An unused coupon is a success state, not a rejection.
      "unused coupon",
    ]) {
      expect(sanitizeUserFacingMessage(plumbing)).toBe(GENERIC);
    }
  });

  it("replaces allowlisted copy that still looks internal", () => {
    // Matches /invalid (email|password|credentials)/ but is plainly a dump.
    for (const leak of [
      "Database error: invalid password hash for user 123",
      "Invalid credentials\n    at AuthService.login (/app/src/auth.ts:12)",
      'Invalid email {"statusCode":400,"path":"/auth/login"}',
      "Invalid password — see https://internal.example.com/runbook",
      "PrismaClientKnownRequestError: invalid email",
      "Invalid credentials: user is undefined",
      `Invalid password ${"x".repeat(220)}`,
    ]) {
      expect(sanitizeUserFacingMessage(leak)).toBe(GENERIC);
    }
  });

  it("uses the caller's fallback rather than generic copy", () => {
    // Matches /invalid (email|password|credentials)/, so it reaches the
    // internal-marker guard rather than failing the allowlist first.
    expect(
      sanitizeUserFacingMessage(
        "Invalid credentials ECONNREFUSED 10.0.0.4:5432",
        "Upload failed"
      )
    ).toBe("Upload failed");
    expect(sanitizeUserFacingMessage(undefined, "Upload failed")).toBe(
      "Upload failed"
    );
    expect(sanitizeUserFacingMessage("   ", "Upload failed")).toBe(
      "Upload failed"
    );
  });

  it("never calls a bare message offline", () => {
    // expo/fetch (the global fetch since SDK 56) prefixes the native
    // description with "fetch failed: ", so that is the shape this app sees
    // today. The bare forms below are the same NSURLError/OkHttp descriptions
    // unprefixed — a native module reporting one directly, rather than
    // anything React Native's own fetch polyfill produces (it discards the
    // description and rejects with one of its two fixed messages).
    for (const transport of [
      "Network request failed",
      "Network request timed out",
      "fetch failed: The Internet connection appears to be offline.",
      'fetch failed: Unable to resolve host "api.storytimeapp.me"',
      "The request timed out.",
      "connect timed out",
      "Read timed out",
      "The network connection was lost.",
      "timeout",
    ]) {
      expect(sanitizeUserFacingMessage(transport, "nope")).toBe("nope");
      expect(getUserFacingError(new TypeError(transport))).toBe(OFFLINE);
    }
  });

  it("does not treat a server timeout string as an offline device", () => {
    // Status is gone by the time a message reaches here, so the wording has to
    // carry it: a gateway/upstream timeout is ours, not the user's connection,
    // and neither is a backend operation that timed out internally. The two
    // "Timeout" strings matched the earlier bare /timeout/, "network error
    // occurred" the earlier bare /network error/, and the moderation line the
    // earlier bare /offline/. The other two are guards against fixing this by
    // matching /timed out/ or "failed to connect to" instead — neither matched
    // before either.
    for (const serverSide of [
      "Gateway Timeout",
      "Upstream request timeout",
      "Coupon lookup timed out after 30s",
      "An unexpected network error occurred. Please try again.",
      // A host the SERVER could not reach, and a sentence that merely says the
      // word. Neither is the parent's connection.
      "Failed to connect to Redis at redis://10.0.0.1:6379 (ECONNREFUSED)",
      "Story is offline for moderation",
    ]) {
      expect(sanitizeUserFacingMessage(serverSide, "Try again")).toBe(
        "Try again"
      );
    }
  });

  it("falls back instead of throwing when the value is not a string", () => {
    // Polled job bodies reach this function straight from response.json(), so
    // the `string` type is the backend's promise, not a guarantee. An object
    // here used to throw inside .trim() during render.
    // `null` and `undefined` already returned the fallback via `?.trim()`;
    // the object, array, number and boolean cases are the ones that threw.
    for (const notAString of [
      { code: 500, detail: "boom" },
      ["boom"],
      42,
      true,
      null,
    ]) {
      expect(sanitizeUserFacingMessage(notAString, "Try again")).toBe(
        "Try again"
      );
    }
  });
});

describe("getUserFacingError", () => {
  it("maps ApiError status codes to our own copy when the body is not showable", () => {
    const cases: [number, string][] = [
      [401, "You don't have access to this. Try signing in again."],
      [403, "You don't have access to this. Try signing in again."],
      [404, "We couldn't find that. It may have been removed."],
      [429, "Too many requests. Please wait a moment and try again."],
      [500, "Something went wrong on our end. Please try again shortly."],
      [422, "That didn't work. Please check your details and try again."],
    ];
    for (const [status, copy] of cases) {
      expect(
        getUserFacingError(new ApiError("relation does not exist", status))
      ).toBe(copy);
    }
  });

  it("keeps a showable ApiError body over the status copy", () => {
    expect(getUserFacingError(new ApiError("Email not verified", 403))).toBe(
      "Email not verified"
    );
  });

  it("does not leak an internal-looking body even on a known status", () => {
    expect(
      getUserFacingError(
        new ApiError(
          "Invalid credentials at Object.verify (/app/src/a.ts:1)",
          401
        )
      )
    ).toBe("You don't have access to this. Try signing in again.");
  });

  it("handles plain Errors and non-Error throws", () => {
    expect(getUserFacingError(new Error("Too many requests"))).toBe(
      "Too many requests"
    );
    expect(
      getUserFacingError(new Error("Cannot read property 'id' of null"))
    ).toBe(GENERIC);
    expect(getUserFacingError("just a string")).toBe(GENERIC);
    expect(getUserFacingError(undefined)).toBe(GENERIC);
    expect(getUserFacingError(null)).toBe(GENERIC);
    expect(getUserFacingError({ message: "Email not verified" })).toBe(GENERIC);
  });

  it("falls back to generic copy for a status no rule covers", () => {
    expect(getUserFacingError(new ApiError("weird", 0))).toBe(GENERIC);
  });

  it("detects offline for transport failures", () => {
    // A transport failure never carries a status: expo/fetch rejects with a
    // FetchError ("fetch failed: ..."), XHR paths with RN's own TypeError.
    expect(
      getUserFacingError(
        new FetchError("The Internet connection appears to be offline.")
      )
    ).toBe(OFFLINE);
    expect(getUserFacingError(new TypeError("Network request failed"))).toBe(
      OFFLINE
    );
  });

  it("does not blame the device for a server-side timeout", () => {
    // An ApiError always came from an HTTP response, so it is a server fault
    // however its body is worded. Telling the parent to check their connection
    // would send them to fix something that is not broken.
    expect(getUserFacingError(new ApiError("Gateway Timeout", 504))).toBe(
      "Something went wrong on our end. Please try again shortly."
    );
    expect(getUserFacingError(new ApiError("Request timeout", 408))).toBe(
      "That didn't work. Please check your details and try again."
    );
    expect(
      getUserFacingError(new ApiError("Network request failed", 500))
    ).toBe("Something went wrong on our end. Please try again shortly.");
  });

  it("tells the user to retry, not to sign in again, when a token refresh failed transiently", () => {
    const err = new ApiError(
      "Authentication temporary failure, try again",
      401
    );
    err.transientAuth = true;
    expect(getUserFacingError(err)).toBe(
      "We couldn't confirm you're signed in. Please try again."
    );
  });
});

describe("offline classification", () => {
  const cyclic = new Error("Network request failed");
  cyclic.cause = cyclic;
  const wrap = (cause: unknown) =>
    new Error(cause instanceof Error ? cause.message : String(cause), {
      cause,
    });

  it.each([
    [
      "a TypeError from fetch",
      new TypeError("Network request failed"),
      OFFLINE,
    ],
    [
      "an expo FetchError",
      new FetchError("The Internet connection appears to be offline."),
      OFFLINE,
    ],
    [
      "a transport error wrapped in a cause",
      wrap(new TypeError("Network request failed")),
      OFFLINE,
    ],
    [
      "a transport error two causes down",
      wrap(wrap(new FetchError("The network connection was lost."))),
      OFFLINE,
    ],
    ["a plain Error", new Error("Network request failed"), "fallback"],
    [
      "a plain Error wrapping a plain Error",
      wrap(new Error("fetch failed: Unable to resolve host")),
      "fallback",
    ],
    ["an ApiError", new ApiError("Network request failed", 200), GENERIC],
    ["a cyclic cause chain", cyclic, "fallback"],
  ])("classifies %s", (_label, thrown, copy) => {
    expect(getUserFacingError(thrown, "fallback")).toBe(copy);
  });

  it("does not report a plain Error as offline in the coupon path", () => {
    expect(
      sanitizeCouponMessage(new Error("Network request failed"), "fallback")
    ).toBe("fallback");
  });
});

describe("getUserFacingError with a site fallback", () => {
  const SITE = "Failed to link Google account.";

  it.each([
    [
      "an HTTP 500 whose body reads like a transport failure",
      new ApiError("Network request failed", 500),
      "Something went wrong on our end. Please try again shortly.",
    ],
    [
      "an HTTP 429 with an unshowable body",
      new ApiError("Throttled", 429),
      "Too many requests. Please wait a moment and try again.",
    ],
    ["a transport failure", new TypeError("Network request failed"), OFFLINE],
    ["an unrecognised error", new Error("kaboom at line 3"), SITE],
    ["a thrown string", "Network request failed", SITE],
  ])("shows the right copy for %s", (_label, thrown, copy) => {
    expect(getUserFacingError(thrown, SITE)).toBe(copy);
  });

  it("lets its own copy through a later string sanitiser", () => {
    for (const copy of [
      OFFLINE,
      GENERIC,
      "Too many requests. Please wait a moment and try again.",
      "Something went wrong on our end. Please try again shortly.",
      "We couldn't confirm you're signed in. Please try again.",
    ]) {
      expect(sanitizeUserFacingMessage(copy, "nope")).toBe(copy);
    }
  });
});

describe("getUserFacingError with a wrapped ApiError", () => {
  const wrap = (err: unknown) => new Error("wrapped", { cause: err });

  it("uses the status copy of an ApiError found in `cause`", () => {
    expect(getUserFacingError(wrap(new ApiError("Throttled", 429)))).toBe(
      "Too many requests. Please wait a moment and try again."
    );
    expect(getUserFacingError(wrap(new ApiError("Missing row", 404)))).toBe(
      "We couldn't find that. It may have been removed."
    );
  });

  it("uses transient-auth copy for a wrapped transient 401", () => {
    const err = new ApiError(
      "Authentication temporary failure, try again",
      401
    );
    err.transientAuth = true;
    expect(getUserFacingError(wrap(err))).toBe(
      "We couldn't confirm you're signed in. Please try again."
    );
  });

  it("finds an ApiError more than one level down", () => {
    expect(getUserFacingError(wrap(wrap(new ApiError("Throttled", 429))))).toBe(
      "Too many requests. Please wait a moment and try again."
    );
  });

  it("does not loop on a cyclic cause chain", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    (a as Error & { cause?: unknown }).cause = b;
    expect(getUserFacingError(a)).toBe(GENERIC);
  });
});

describe("message length guard", () => {
  it("rejects a huge message without scanning it quadratically", () => {
    const huge = "subscription ".repeat(8000);
    const start = Date.now();
    expect(sanitizeUserFacingMessage(huge)).toBe(GENERIC);
    expect(Date.now() - start).toBeLessThan(100);
  });
});

describe("sanitizeCouponMessage", () => {
  const FALLBACK = "That coupon couldn't be applied.";

  it("passes through the backend's coupon messages verbatim", () => {
    for (const message of [
      "Invalid coupon code",
      "Coupon is no longer valid",
      "Coupon is no longer valid or has reached its usage limit",
      "Coupon or account no longer available",
      "This coupon has expired",
      "This coupon has no valid free days",
      "This coupon has reached its usage limit",
      "This coupon is no longer active",
      "This coupon is not yet valid",
      "This coupon type cannot be redeemed here",
      "You have already redeemed this coupon",
    ]) {
      expect(sanitizeCouponMessage(message, FALLBACK)).toBe(message);
    }
  });

  it("rejects text that only matches a general pattern such as an expired code", () => {
    for (const message of [
      "Coupon code has expired for tenant 9",
      "The verification code has expired",
      "Invalid email or password",
      "coupon cache has expired for tenant 9, refetching from origin",
    ]) {
      expect(sanitizeCouponMessage(message, FALLBACK)).toBe(FALLBACK);
    }
  });

  it("does not call a bare message offline", () => {
    expect(sanitizeCouponMessage("Network request failed", FALLBACK)).toBe(
      FALLBACK
    );
  });

  it("never reports an HTTP error as offline, even when its body reads like one", () => {
    expect(
      sanitizeCouponMessage(
        new ApiError("Network request failed", 500),
        FALLBACK
      )
    ).toBe(FALLBACK);
    expect(
      sanitizeCouponMessage(
        new Error("wrapped", {
          cause: new ApiError("Network request failed", 500),
        }),
        FALLBACK
      )
    ).toBe(FALLBACK);
  });

  it("keeps the coupon message of an HTTP error", () => {
    expect(
      sanitizeCouponMessage(
        new ApiError("This coupon has expired", 400),
        FALLBACK
      )
    ).toBe("This coupon has expired");
  });

  it("reports a transport failure thrown by fetch as offline", () => {
    expect(
      sanitizeCouponMessage(new TypeError("Network request failed"), FALLBACK)
    ).toBe(OFFLINE);
  });

  it("reports a transport failure as offline even when its wrapper has no message", () => {
    expect(
      sanitizeCouponMessage(
        new Error("", { cause: new TypeError("Network request failed") }),
        FALLBACK
      )
    ).toBe(OFFLINE);
  });

  it("falls back for empty or non-string values", () => {
    expect(sanitizeCouponMessage(new Error(""), FALLBACK)).toBe(FALLBACK);
    expect(sanitizeCouponMessage(undefined, FALLBACK)).toBe(FALLBACK);
    expect(sanitizeCouponMessage({ code: 1 }, FALLBACK)).toBe(FALLBACK);
  });
});

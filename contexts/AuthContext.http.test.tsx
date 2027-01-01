import { Alert, Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import useAuth, { AuthProvider } from "./AuthContext";
import { setSentryUser } from "../utils/sentry";

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  multiRemove: jest.fn(),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "uuid" }));
jest.mock("expo-application", () => ({}));
jest.mock("@react-native-google-signin/google-signin", () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: jest.fn().mockResolvedValue({ data: { idToken: "id-token" } }),
  },
  isSuccessResponse: (response: { type?: string }) =>
    response.type !== "cancelled",
}));
jest.mock("@invertase/react-native-apple-authentication", () => ({
  appleAuth: {
    performRequest: jest.fn().mockResolvedValue({ user: "apple-user" }),
    getCredentialStateForUser: jest.fn().mockResolvedValue(0),
    State: { AUTHORIZED: 1 },
    Operation: { LOGIN: 1 },
    Scope: { EMAIL: 0, FULL_NAME: 1 },
  },
  appleAuthAndroid: {},
}));
jest.mock("../utils/secureTokenStorage", () => ({
  secureTokenStorage: {
    hasAccessToken: jest.fn().mockResolvedValue(false),
    hasRefreshToken: jest.fn().mockResolvedValue(false),
    clearTokens: jest.fn(),
    setTokens: jest.fn(),
  },
}));
jest.mock("../utils/notifications", () => ({
  cleanupPushNotifications: jest.fn(),
}));
jest.mock("../utils/sentry", () => ({
  setSentryUser: jest.fn(),
  clearSentryUser: jest.fn(),
}));
jest.mock("../utils/crashlytics", () => ({
  setCrashlyticsUser: jest.fn(),
  clearCrashlyticsUser: jest.fn(),
}));
jest.mock("../constants", () => ({
  ...jest.requireActual("../constants"),
  BASE_URL: "https://api.test/api/v1",
  API_V2_URL: "https://api.test/api/v2",
}));

type Ctx = ReturnType<typeof useAuth>;
let ctx: Ctx;
const Probe = () => {
  ctx = useAuth();
  return <Text>probe</Text>;
};

const SERVER = "Something went wrong on our end. Please try again shortly.";
const RATE_LIMITED = "Too many requests. Please wait a moment and try again.";
const OFFLINE =
  "You appear to be offline. Check your connection and try again.";
const EMAIL = "parent@example.com";

const flows: Record<string, [string, (cb: (m: string) => void) => unknown]> = {
  login: [
    "/auth/login",
    (setErrorCb) =>
      ctx.login({ email: EMAIL, password: "pw", setErrorCb } as never),
  ],
  signUp: [
    "/auth/register",
    (setErrorCb) =>
      ctx.signUp({
        email: EMAIL,
        password: "pw",
        fullName: "A Parent",
        setErrorCb,
      } as never),
  ],
  requestPasswordReset: [
    "/auth/request-password-reset",
    (setErrorCb) =>
      ctx.requestPasswordReset({ email: EMAIL, setErrorCb } as never),
  ],
  resetPassword: [
    "/auth/reset-password",
    (setErrorCb) =>
      ctx.resetPassword({
        email: EMAIL,
        token: "123456",
        newPassword: "pw",
        setErrorCb,
      } as never),
  ],
  googleAuth: ["/auth/google", () => ctx.handleGoogleAuth()],
};

const fetchMock = jest.fn();
let alertSpy: jest.SpyInstance;
let renderer: ReturnType<typeof TestRenderer.create> | undefined;

const failAt = (path: string, failure: () => Promise<unknown>) =>
  fetchMock.mockImplementation((url: string) =>
    url.endsWith(path)
      ? failure()
      : Promise.resolve({ ok: true, status: 200, json: async () => ({}) })
  );

const httpFailure = (status: number, message: string) => () =>
  Promise.resolve({
    ok: false,
    status,
    statusText: "",
    json: async () => ({ success: false, statusCode: status, message }),
  });

beforeEach(async () => {
  global.fetch = fetchMock as unknown as typeof fetch;
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  await act(async () => {
    renderer = TestRenderer.create(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
  });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  alertSpy.mockRestore();
  fetchMock.mockReset();
});

const shown = async (flow: string) => {
  const [, run] = flows[flow];
  const setErrorCb = jest.fn();
  await act(async () => {
    await Promise.resolve()
      .then(() => run(setErrorCb))
      .catch(() => undefined);
  });
  return flow === "googleAuth"
    ? alertSpy.mock.calls.at(-1)?.[0]
    : setErrorCb.mock.calls.at(-1)?.[0];
};

describe.each(Object.keys(flows))("%s over real HTTP", (flow) => {
  const [path] = flows[flow];

  it("reports an HTTP 500 as a server failure, whatever its body says", async () => {
    failAt(path, httpFailure(500, "Network request failed"));
    expect(await shown(flow)).toBe(SERVER);
  });

  it("reports an HTTP 429 as rate limiting", async () => {
    failAt(path, httpFailure(429, "Throttled"));
    expect(await shown(flow)).toBe(RATE_LIMITED);
  });

  it("reports a rejected fetch as offline", async () => {
    failAt(path, () => Promise.reject(new TypeError("Network request failed")));
    expect(await shown(flow)).toBe(OFFLINE);
  });
});

describe("sign-in messages the app writes itself", () => {
  const google = GoogleSignin as unknown as Record<string, jest.Mock>;
  const alerted = async (run: () => unknown) => {
    await act(async () => {
      await run();
    });
    return alertSpy.mock.calls.at(-1)?.[0];
  };

  it.each([
    [
      "Google Play services are missing",
      () => google.hasPlayServices.mockResolvedValueOnce(false),
      "You don't have google play services enabled, enable it and try again.",
    ],
    [
      "Google Play services are unavailable on the device",
      () =>
        google.hasPlayServices.mockRejectedValueOnce(
          Object.assign(new Error("Play services not available"), {
            code: "PLAY_SERVICES_NOT_AVAILABLE",
          })
        ),
      "You don't have google play services enabled, enable it and try again.",
    ],
    [
      "the Google SDK throws",
      () =>
        google.signIn.mockRejectedValueOnce(new Error("DEVELOPER_ERROR 10")),
      "Authentication unsuccessful, try again",
    ],
    [
      "the Google sign-in is cancelled",
      () => google.signIn.mockResolvedValueOnce({ type: "cancelled" }),
      "Authentication unsuccessful, try again",
    ],
    [
      "Google returns no identity token",
      () => google.signIn.mockResolvedValueOnce({ data: { idToken: null } }),
      "No identity token returned",
    ],
  ])("shows its own copy when %s", async (_label, arrange, copy) => {
    arrange();
    expect(await alerted(() => ctx.handleGoogleAuth())).toBe(copy);
  });

  it("shows its own copy when Apple does not authorise", async () => {
    expect(await alerted(() => ctx.handleAppleAuth())).toBe(
      "Apple Auth Failed"
    );
  });

  it("still hides a server diagnostic from the OAuth response", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: false,
        message: "Prisma P2002 at oauth.service.ts:88",
      }),
    });
    expect(await alerted(() => ctx.handleGoogleAuth())).toBe(
      "Something went wrong. Please try again."
    );
  });
});

describe.each([
  ["Google", "/auth/google", () => ctx.handleGoogleAuth()],
  [
    "Apple",
    "/auth/apple",
    () => {
      const apple = jest.requireMock(
        "@invertase/react-native-apple-authentication"
      ).appleAuth as Record<string, jest.Mock>;
      apple.performRequest.mockResolvedValueOnce({
        user: "apple-user",
        identityToken: "apple-token",
      });
      apple.getCredentialStateForUser.mockResolvedValueOnce(1);
      return ctx.handleAppleAuth();
    },
  ],
] as const)("%s sign-in over real HTTP", (_provider, path, run) => {
  const alerted = async () => {
    await act(async () => {
      await run();
    });
    return alertSpy.mock.calls.at(-1)?.[0];
  };

  const nonJson = (status: number, body: string) => () =>
    Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      statusText: "",
      json: async () => {
        throw new SyntaxError(`JSON Parse error: ${body}`);
      },
    });

  it("reports a non-JSON 429 as rate limiting", async () => {
    failAt(path, nonJson(429, "Unexpected character: <"));
    expect(await alerted()).toBe(RATE_LIMITED);
  });

  it("reports a non-JSON 500 as a server failure", async () => {
    failAt(path, nonJson(500, "Unexpected character: <"));
    expect(await alerted()).toBe(SERVER);
  });

  it("reports an empty 503 as a server failure", async () => {
    failAt(path, nonJson(503, "Unexpected end of input"));
    expect(await alerted()).toBe(SERVER);
  });

  it("keeps a non-JSON success body generic", async () => {
    failAt(path, nonJson(200, "Unexpected character: <"));
    expect(await alerted()).toBe("Something went wrong. Please try again.");
  });

  it("reports a JSON 500 as a server failure", async () => {
    failAt(path, httpFailure(500, "Throttled upstream"));
    expect(await alerted()).toBe(SERVER);
  });

  it("asks to link an existing account on a JSON 409", async () => {
    failAt(path, () =>
      Promise.resolve({
        ok: false,
        status: 409,
        statusText: "",
        json: async () => ({
          success: false,
          error: "ACCOUNT_EXISTS_LINK_REQUIRED",
        }),
      })
    );
    expect(await alerted()).toBe("Account Already Exists");
  });

  it("reports a rejected fetch as offline", async () => {
    failAt(path, () => Promise.reject(new TypeError("Network request failed")));
    expect(await alerted()).toBe(OFFLINE);
  });

  const jsonBody = (status: number, body: unknown) => () =>
    Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      statusText: "",
      json: async () => body,
    });

  it.each([
    [429, null, RATE_LIMITED],
    [500, null, SERVER],
    [503, [], SERVER],
    [429, "x", RATE_LIMITED],
    [500, 7, SERVER],
  ])(
    "reports a %i with a %j body by its status",
    async (status, body, copy) => {
      failAt(path, jsonBody(status, body));
      expect(await alerted()).toBe(copy);
    }
  );

  it.each([null, [], "x", { success: true, data: "x" }])(
    "keeps a malformed success body %j generic",
    async (body) => {
      failAt(path, jsonBody(200, body));
      expect(await alerted()).toBe("Something went wrong. Please try again.");
    }
  );

  it("signs in on a valid success body", async () => {
    failAt(
      path,
      jsonBody(200, {
        success: true,
        data: {
          jwt: "jwt",
          refreshToken: "refresh",
          user: { id: "u1", email: EMAIL },
        },
      })
    );
    await alerted();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(ctx.user).toEqual({ id: "u1", email: EMAIL });
    expect(setSentryUser).toHaveBeenLastCalledWith("u1");
  });
});

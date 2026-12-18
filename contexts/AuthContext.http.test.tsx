import { Alert, Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import useAuth, { AuthProvider } from "./AuthContext";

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
  isSuccessResponse: () => true,
}));
jest.mock("@invertase/react-native-apple-authentication", () => ({
  appleAuth: {},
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

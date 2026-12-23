import auth from "./auth";
import { getUserFacingError } from "./errorMessages";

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
jest.mock("../constants", () => ({
  BASE_URL: "https://api.test/api/v1",
  API_V2_URL: "https://api.test/api/v2",
}));

const SERVER = "Something went wrong on our end. Please try again shortly.";
const RATE_LIMITED = "Too many requests. Please wait a moment and try again.";
const OFFLINE =
  "You appear to be offline. Check your connection and try again.";

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

const respond = (status: number, body: unknown) =>
  fetchMock.mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => body,
  });

const calls: Array<[string, () => Promise<unknown>]> = [
  ["login", () => auth.login("parent@example.com", "Secret-pass1")],
  [
    "signup",
    () =>
      auth.signup({
        email: "parent@example.com",
        password: "Secret-pass1",
        fullName: "A Parent",
        role: "parent",
      }),
  ],
  ["verifyEmail", () => auth.verifyEmail("token")],
  [
    "resendVerificationEmail",
    () => auth.resendVerificationEmail("parent@example.com"),
  ],
  [
    "requestPasswordReset",
    () => auth.requestPasswordReset("parent@example.com"),
  ],
  [
    "vaildateResetToken",
    () => auth.vaildateResetToken("parent@example.com", "123456"),
  ],
  [
    "resetpassword",
    () => auth.resetpassword("parent@example.com", "123456", "New-pass1!"),
  ],
];

const shownFor = async (call: () => Promise<unknown>) => {
  const thrown = await call().then(
    () => undefined,
    (err: unknown) => err
  );
  expect(thrown).toBeDefined();
  return getUserFacingError(thrown);
};

describe.each(calls)("auth.%s", (_name, call) => {
  it("reports an HTTP 500 as a server failure, whatever its body says", async () => {
    respond(500, { message: "Network request failed" });
    expect(await shownFor(call)).toBe(SERVER);
  });

  it("reports an HTTP 429 as rate limiting", async () => {
    respond(429, { message: "Throttled" });
    expect(await shownFor(call)).toBe(RATE_LIMITED);
  });

  it("reports a rejected fetch as offline", async () => {
    fetchMock.mockRejectedValue(new TypeError("Network request failed"));
    expect(await shownFor(call)).toBe(OFFLINE);
  });

  it("keeps a showable server message", async () => {
    respond(400, { message: "Invalid credentials" });
    expect(await shownFor(call)).toBe("Invalid credentials");
  });
});

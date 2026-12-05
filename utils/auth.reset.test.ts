import auth from "./auth";

jest.mock("../apiFetch", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../constants", () => ({
  BASE_URL: "https://api.test/api/v1",
  API_V2_URL: jest
    .requireActual("../constants")
    .toApiV2Url("https://api.test/api/v1"),
}));

const fetchMock = jest.fn();

const jsonResponse = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const successBody = (statusCode: number) => ({
  statusCode,
  success: true,
  data: { message: "ok" },
  message: "ok",
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(jsonResponse(200, successBody(200)));
  global.fetch = fetchMock as unknown as typeof fetch;
});

const sentUrl = () => fetchMock.mock.calls[0][0] as string;
const sentInit = () => fetchMock.mock.calls[0][1] as RequestInit;
const sentBody = () => JSON.parse(sentInit().body as string);

const resetCalls = [
  {
    name: "requestPasswordReset",
    path: "request-password-reset",
    call: () => auth.requestPasswordReset("parent@example.com"),
    body: { email: "parent@example.com" },
  },
  {
    name: "vaildateResetToken",
    path: "validate-reset-token",
    call: () => auth.vaildateResetToken("parent@example.com", "01234567"),
    body: { email: "parent@example.com", token: "01234567" },
  },
  {
    name: "resetpassword",
    path: "reset-password",
    call: () =>
      auth.resetpassword("parent@example.com", "01234567", "Secret123!"),
    body: {
      email: "parent@example.com",
      token: "01234567",
      newPassword: "Secret123!",
    },
  },
];

describe("reset code wire format", () => {
  it("sends the validate-reset-token code as a JSON string with its leading zero", async () => {
    await auth.vaildateResetToken("parent@example.com", "01234567");
    expect(sentInit().body).toContain('"token":"01234567"');
    expect(typeof sentBody().token).toBe("string");
  });

  it("sends the reset-password code as a JSON string with its leading zero", async () => {
    await auth.resetpassword("parent@example.com", "01234567", "Secret123!");
    expect(sentInit().body).toContain('"token":"01234567"');
    expect(typeof sentBody().token).toBe("string");
  });
});

describe.each(resetCalls)("$name", ({ path, call, body }) => {
  it(`posts the v1 body to /api/v2/auth/${path}`, async () => {
    await call();
    expect(sentUrl()).toBe(`https://api.test/api/v2/auth/${path}`);
    expect(sentInit().method).toBe("POST");
    expect(sentInit().headers).toMatchObject({
      "Content-Type": "application/json",
    });
    expect(sentBody()).toEqual(body);
  });

  it.each([200, 201])("returns the body on a %i", async (status) => {
    fetchMock.mockResolvedValue(jsonResponse(status, successBody(status)));
    await expect(call()).resolves.toEqual(successBody(status));
  });

  it.each([
    [404, "Invalid reset token"],
    [401, "Reset token has expired"],
    [429, "Too many requests"],
    [503, "Service unavailable"],
  ])("throws the backend message on a %i", async (status, message) => {
    fetchMock.mockResolvedValue(
      jsonResponse(status, {
        statusCode: status,
        success: false,
        error: "Error",
        message,
      })
    );
    await expect(call()).rejects.toThrow(message);
  });
});

describe("toApiV2Url", () => {
  const { toApiV2Url } = jest.requireActual("../constants");

  it.each([
    [
      "https://api.storytimeapp.me/api/v1",
      "https://api.storytimeapp.me/api/v2",
    ],
    [
      "https://dev.api.storytimeapp.me/api/v1/",
      "https://dev.api.storytimeapp.me/api/v2",
    ],
  ])("maps %s to %s", (input, expected) => {
    expect(toApiV2Url(input)).toBe(expected);
  });

  it.each([undefined, "", "https://api.test", "https://api.test/api/v10"])(
    "returns undefined for %j",
    (input) => {
      expect(toApiV2Url(input)).toBeUndefined();
    }
  );
});

describe("auth calls outside the reset flow", () => {
  it("keeps send-verification on v1", async () => {
    await auth.resendVerificationEmail("parent@example.com");
    expect(sentUrl()).toBe("https://api.test/api/v1/auth/send-verification");
  });
});

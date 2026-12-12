import auth from "./auth";

jest.mock("../apiFetch", () => ({ __esModule: true, default: jest.fn() }));
const mockConstants: { API_V2_URL: string | undefined } = {
  API_V2_URL: undefined,
};
jest.mock("../constants", () => ({
  BASE_URL: "https://api.test/api/v1",
  get API_V2_URL() {
    return mockConstants.API_V2_URL;
  },
}));

const fetchMock = jest.fn();

beforeEach(() => {
  mockConstants.API_V2_URL = jest
    .requireActual("../constants")
    .toApiV2Url("https://api.test/api/v1");
});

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

const routeMissing = (path: string) =>
  jsonResponse(404, {
    statusCode: 404,
    success: false,
    error: "Not Found",
    message: `Cannot POST ${path}`,
    path,
  });

const notJson = (status: number) => ({
  ok: false,
  status,
  json: async () => {
    throw new SyntaxError("Unexpected token <");
  },
});

const sentUrls = () => fetchMock.mock.calls.map(([url]) => url as string);

describe("requestPasswordReset before the v2 routes are deployed", () => {
  const request = () => auth.requestPasswordReset("parent@example.com");

  it("asks v1 for a code when v2 answers with a missing-route 404", async () => {
    fetchMock
      .mockResolvedValueOnce(
        routeMissing("/api/v2/auth/request-password-reset")
      )
      .mockResolvedValueOnce(jsonResponse(200, successBody(200)));
    await expect(request()).resolves.toEqual(successBody(200));
    expect(sentUrls()).toEqual([
      "https://api.test/api/v2/auth/request-password-reset",
      "https://api.test/api/v1/auth/request-password-reset",
    ]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      email: "parent@example.com",
    });
    expect(fetchMock.mock.calls[1][1].headers).toMatchObject({
      "Content-Type": "application/json",
    });
  });

  it("throws the v1 message when the v1 fallback fails", async () => {
    fetchMock
      .mockResolvedValueOnce(
        routeMissing("/api/v2/auth/request-password-reset")
      )
      .mockResolvedValueOnce(
        jsonResponse(429, {
          statusCode: 429,
          success: false,
          error: "Too Many Requests",
          message: "Too many requests. Please wait a moment and try again.",
        })
      );
    await expect(request()).rejects.toThrow(
      "Too many requests. Please wait a moment and try again."
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("answers an unknown email on the v1 fallback like a known one", async () => {
    const known = jsonResponse(200, {
      statusCode: 200,
      success: true,
      data: { message: "Password reset token sent" },
      message: "Password reset token sent",
    });
    fetchMock
      .mockResolvedValueOnce(
        routeMissing("/api/v2/auth/request-password-reset")
      )
      .mockResolvedValueOnce(known);
    const knownResult = await request();

    fetchMock
      .mockResolvedValueOnce(
        routeMissing("/api/v2/auth/request-password-reset")
      )
      .mockResolvedValueOnce(
        jsonResponse(404, {
          statusCode: 404,
          success: false,
          error: "Not Found",
          message: "User not found",
        })
      );
    await expect(request()).resolves.toEqual(knownResult);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it.each([
    [
      "a v2 404 from the reset handler",
      jsonResponse(404, {
        statusCode: 404,
        success: false,
        error: "Not Found",
        message: "Invalid reset token",
      }),
      "Invalid reset token",
    ],
    [
      "a missing-route 404 for another path",
      routeMissing("/api/v2/auth/reset-password"),
      "Cannot POST /api/v2/auth/reset-password",
    ],
    [
      "a 404 without a JSON body",
      notJson(404),
      "Failed to request password reset",
    ],
    [
      "a missing-route message on a non-404 status",
      jsonResponse(405, {
        statusCode: 405,
        success: false,
        error: "Method Not Allowed",
        message: "Cannot POST /api/v2/auth/request-password-reset",
      }),
      "Cannot POST /api/v2/auth/request-password-reset",
    ],
  ])("does not fall back on %s", async (_case, response, message) => {
    fetchMock.mockResolvedValueOnce(response);
    await expect(request()).rejects.toThrow(message);
    expect(sentUrls()).toEqual([
      "https://api.test/api/v2/auth/request-password-reset",
    ]);
  });
});

describe.each([
  {
    name: "vaildateResetToken",
    path: "validate-reset-token",
    call: (token: string) =>
      auth.vaildateResetToken("parent@example.com", token),
    fallbackMessage: "Failed to validate reset token",
  },
  {
    name: "resetpassword",
    path: "reset-password",
    call: (token: string) =>
      auth.resetpassword("parent@example.com", token, "Secret123!"),
    fallbackMessage: "Password reset failed",
  },
])(
  "$name routes the code to the version that issued it",
  ({ path, call, fallbackMessage }) => {
    it("sends a 6-digit code to v1 only", async () => {
      await expect(call("012345")).resolves.toEqual(successBody(200));
      expect(sentUrls()).toEqual([`https://api.test/api/v1/auth/${path}`]);
      expect(sentBody().token).toBe("012345");
    });

    it("does not resend a rejected 6-digit code to v2", async () => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(404, {
          statusCode: 404,
          success: false,
          error: "Not Found",
          message: "Invalid reset token",
        })
      );
      await expect(call("012345")).rejects.toThrow("Invalid reset token");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("does not resend a rejected 8-digit code to v1", async () => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(404, {
          statusCode: 404,
          success: false,
          error: "Not Found",
          message: "Invalid reset token",
        })
      );
      await expect(call("01234567")).rejects.toThrow("Invalid reset token");
      expect(sentUrls()).toEqual([`https://api.test/api/v2/auth/${path}`]);
    });

    it("hides the routing message when v2 is missing for an 8-digit code", async () => {
      fetchMock.mockResolvedValueOnce(routeMissing(`/api/v2/auth/${path}`));
      const result = call("01234567");
      await expect(result).rejects.toThrow(fallbackMessage);
      await expect(result).rejects.not.toThrow(/Cannot POST/);
      expect(sentUrls()).toEqual([`https://api.test/api/v2/auth/${path}`]);
    });
  }
);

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

describe("reset calls when BASE_URL has no v2 counterpart", () => {
  beforeEach(() => {
    mockConstants.API_V2_URL = undefined;
  });

  it("requests the code from v1 without calling an undefined v2 URL", async () => {
    await expect(
      auth.requestPasswordReset("parent@example.com")
    ).resolves.toEqual(successBody(200));
    expect(sentUrls()).toEqual([
      "https://api.test/api/v1/auth/request-password-reset",
    ]);
  });

  it.each([
    [
      "vaildateResetToken",
      () => auth.vaildateResetToken("parent@example.com", "01234567"),
      "Failed to validate reset token",
    ],
    [
      "resetpassword",
      () => auth.resetpassword("parent@example.com", "01234567", "Secret123!"),
      "Password reset failed",
    ],
  ])(
    "%s rejects an 8-digit code without sending it",
    async (_name, call, message) => {
      await expect(call()).rejects.toThrow(message);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it("still sends a 6-digit code to v1", async () => {
    await auth.vaildateResetToken("parent@example.com", "012345");
    expect(sentUrls()).toEqual([
      "https://api.test/api/v1/auth/validate-reset-token",
    ]);
  });
});

import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { ApiError } from "../apiFetch";
import auth from "../utils/auth";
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
  GoogleSignin: { configure: jest.fn() },
  isSuccessResponse: jest.fn(),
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
jest.mock("../utils/auth", () => ({
  __esModule: true,
  publicHeaders: {},
  default: {
    login: jest.fn(),
    signup: jest.fn(),
    verifyEmail: jest.fn(),
    resendVerificationEmail: jest.fn(),
    requestPasswordReset: jest.fn(),
    vaildateResetToken: jest.fn(),
    resetpassword: jest.fn(),
    setInAppPin: jest.fn(),
    verifyInAppPin: jest.fn(),
    udpateInAppPin: jest.fn(),
    requestPinReset: jest.fn(),
    validatePinResetOtp: jest.fn(),
    resetInAppPin: jest.fn(),
    changePassword: jest.fn(),
    deleteAccount: jest.fn(),
  },
}));

type Ctx = ReturnType<typeof useAuth>;
let ctx: Ctx;
const Probe = () => {
  ctx = useAuth();
  return <Text>probe</Text>;
};

const mockedAuth = auth as unknown as Record<string, jest.Mock>;
const EMAIL = "parent@example.com";

type Flow = {
  authFn: string;
  run: (setErrorCb: (m: string) => void) => unknown;
};

const flows: Record<string, Flow> = {
  login: {
    authFn: "login",
    run: (setErrorCb) =>
      ctx.login({ email: EMAIL, password: "pw", setErrorCb } as never),
  },
  signUp: {
    authFn: "signup",
    run: (setErrorCb) =>
      ctx.signUp({
        email: EMAIL,
        password: "pw",
        fullName: "A Parent",
        setErrorCb,
      } as never),
  },
  verifyEmail: {
    authFn: "verifyEmail",
    run: (setErrorCb) =>
      ctx.verifyEmail({ token: "123456", setErrorCb } as never),
  },
  requestPasswordReset: {
    authFn: "requestPasswordReset",
    run: (setErrorCb) =>
      ctx.requestPasswordReset({ email: EMAIL, setErrorCb } as never),
  },
  validatePasswordReset: {
    authFn: "vaildateResetToken",
    run: (setErrorCb) =>
      ctx.validatePasswordReset({
        email: EMAIL,
        token: "12345678",
        setErrorCb,
      } as never),
  },
  resetPassword: {
    authFn: "resetpassword",
    run: (setErrorCb) =>
      ctx.resetPassword({
        email: EMAIL,
        token: "12345678",
        newPassword: "pw",
        setErrorCb,
      } as never),
  },
  verifyInAppPin: {
    authFn: "verifyInAppPin",
    run: (setErrorCb) =>
      ctx.verifyInAppPin({ pin: "123456", setErrorCb } as never),
  },
  setInAppPin: {
    authFn: "setInAppPin",
    run: (setErrorCb) =>
      ctx.setInAppPin({ pin: "123456", setErrorCb } as never),
  },
  validatePinResetOtp: {
    authFn: "validatePinResetOtp",
    run: (setErrorCb) =>
      ctx.validatePinResetOtp({ otp: "123456", setErrorCb } as never),
  },
  changePassword: {
    authFn: "changePassword",
    run: (setErrorCb) =>
      ctx.changePassword({
        oldPassword: "Old-pass1!",
        newPassword: "New-pass1!",
        setErrorCb,
        onSuccess: jest.fn(),
      } as never),
  },
  deleteAccount: {
    authFn: "deleteAccount",
    run: (setErrorCb) => ctx.deleteAccount(setErrorCb as never),
  },
  resetPinWithOtp: {
    authFn: "resetInAppPin",
    run: (setErrorCb) =>
      ctx.resetPinWithOtp({
        otp: "123456",
        newPin: "123456",
        confirmNewPin: "654321",
        setErrorCb,
      } as never),
  },
};

const cases: Array<[keyof typeof flows, string]> = [
  ["login", "Invalid email or password"],
  ["login", "Invalid credentials"],
  ["login", "Email not verified. Please check your inbox."],
  ["signUp", "User with this email already exists"],
  ["signUp", "Email already in use"],
  [
    "signUp",
    "Password must be at least 8 characters long and contain at least 1 uppercase letter, 1 lowercase letter, 1 number, and 1 symbol",
  ],
  ["verifyEmail", "Invalid verification token"],
  ["verifyEmail", "Invalid or expired token"],
  ["requestPasswordReset", "Invalid email format"],
  ["validatePasswordReset", "Invalid reset token"],
  ["validatePasswordReset", "Reset token has expired"],
  ["resetPassword", "Password is too long (max 32 characters)"],
  ["verifyInAppPin", "Incorrect PIN"],
  ["verifyInAppPin", "Incorrect PIN or no PIN set"],
  ["setInAppPin", "PIN must be exactly 6 digits"],
  ["validatePinResetOtp", "Invalid or expired OTP"],
  ["validatePinResetOtp", "OTP has expired. Please request a new one."],
  ["resetPinWithOtp", "New PIN and confirmation do not match"],
  ["resetPinWithOtp", "Invalid OTP or PIN mismatch"],
];

let renderer: ReturnType<typeof TestRenderer.create> | undefined;

beforeEach(async () => {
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
  jest.clearAllMocks();
});

it.each(cases)("%s shows %j verbatim", async (flow, message) => {
  const { authFn, run } = flows[flow];
  mockedAuth[authFn].mockResolvedValue({
    success: false,
    statusCode: 400,
    message,
  });
  const setErrorCb = jest.fn();
  await act(async () => {
    await Promise.resolve()
      .then(() => run(setErrorCb))
      .catch(() => undefined);
  });
  expect(setErrorCb).toHaveBeenLastCalledWith(message);
});

it("does not show a diagnostic that only resembles an auth message", async () => {
  mockedAuth.login.mockResolvedValue({
    success: false,
    statusCode: 401,
    message: "Invalid password hash for user 123",
  });
  const setErrorCb = jest.fn();
  await act(async () => {
    await flows.login.run(setErrorCb);
  });
  expect(setErrorCb).not.toHaveBeenCalledWith(
    "Invalid password hash for user 123"
  );
});

it.each(
  Object.keys(flows).flatMap((flow) => [
    [
      flow,
      new ApiError("Network request failed", 500),
      "Something went wrong on our end. Please try again shortly.",
    ],
    [
      flow,
      new TypeError("Network request failed"),
      "You appear to be offline. Check your connection and try again.",
    ],
  ]) as Array<[keyof typeof flows, Error, string]>
)("%s classifies a thrown %p by the error", async (flow, thrown, copy) => {
  const { authFn, run } = flows[flow];
  mockedAuth[authFn].mockRejectedValue(thrown);
  const setErrorCb = jest.fn();
  await act(async () => {
    await Promise.resolve()
      .then(() => run(setErrorCb))
      .catch(() => undefined);
  });
  expect(setErrorCb).toHaveBeenLastCalledWith(copy);
});

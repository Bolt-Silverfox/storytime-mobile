import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Alert } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import apiFetch, { ApiError } from "../../../apiFetch";
import useUploadCustomAvatar from "./useUploadCustomAvatar";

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
jest.mock("expo-file-system", () => ({
  File: class MockFile {},
}));
jest.mock("../../../components/Icon", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../constants", () => ({
  BASE_URL: "https://api.test",
}));
jest.mock("../../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({ user: { id: "user-1" } }),
}));
jest.mock("../../../apiFetch", () => {
  const actual = jest.requireActual("../../../apiFetch");
  return { ...actual, __esModule: true, default: jest.fn() };
});

const mockedApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

const GENERIC = "Something went wrong. Please try again.";

const uploadAndGetAlert = async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  const hook = {
    current: undefined as unknown as ReturnType<typeof useUploadCustomAvatar>,
  };
  const Probe = () => {
    hook.current = useUploadCustomAvatar({ onSuccess: jest.fn() });
    return null;
  };
  let renderer!: ReturnType<typeof TestRenderer.create>;
  await act(async () => {
    renderer = TestRenderer.create(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>
    );
  });
  await act(async () => {
    await hook.current.mutateAsync("file:///avatar.jpg").catch(() => {});
  });
  await act(async () => renderer.unmount());
  client.clear();
  return alert.mock.calls;
};

afterEach(() => {
  jest.restoreAllMocks();
  mockedApiFetch.mockReset();
});

describe("useUploadCustomAvatar error alert", () => {
  it("tells the user to log in again when the upload is rejected with 401", async () => {
    mockedApiFetch.mockRejectedValue(new ApiError("Unauthorized", 401));

    const calls = await uploadAndGetAlert();

    expect(calls).toEqual([
      [
        "Failed to upload avatar",
        "Your session has expired. Please log in again.",
      ],
    ]);
  });

  it("gives retry advice when the token refresh failed transiently", async () => {
    const transient = new ApiError(
      "Authentication temporary failure, try again",
      401
    );
    transient.transientAuth = true;
    mockedApiFetch.mockRejectedValue(transient);

    const calls = await uploadAndGetAlert();

    expect(calls).toEqual([
      [
        "Failed to upload avatar",
        "We couldn't confirm you're signed in. Please try again.",
      ],
    ]);
  });

  it("still filters an arbitrary backend message", async () => {
    mockedApiFetch.mockResolvedValue({
      json: async () => ({
        success: false,
        message: "Prisma P2002 unique constraint failed on avatars_user_id",
      }),
    } as unknown as Response);

    const calls = await uploadAndGetAlert();

    expect(calls).toEqual([["Failed to upload avatar", GENERIC]]);
  });

  it("does not treat a backend message that copies the session text as a session expiry", async () => {
    mockedApiFetch.mockResolvedValue({
      json: async () => ({
        success: false,
        message: "Your session has expired. Please log in again.",
      }),
    } as unknown as Response);

    const calls = await uploadAndGetAlert();

    expect(calls).toEqual([["Failed to upload avatar", GENERIC]]);
  });

  it("shows server-error copy for other API failures", async () => {
    mockedApiFetch.mockRejectedValue(new ApiError("Bad gateway", 502));

    const calls = await uploadAndGetAlert();

    expect(calls).toEqual([
      [
        "Failed to upload avatar",
        "Something went wrong on our end. Please try again shortly.",
      ],
    ]);
  });
});

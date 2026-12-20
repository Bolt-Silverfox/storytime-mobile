import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Alert, Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import apiFetch, { ApiError } from "../../../apiFetch";
import useUploadCustomAvatar from "./useUploadCustomAvatar";

jest.mock("../../../apiFetch", () => {
  const actual = jest.requireActual("../../../apiFetch");
  return { __esModule: true, ...actual, default: jest.fn() };
});
jest.mock("expo-file-system", () => ({ File: class {} }));
jest.mock("../../../components/Icon", () => ({
  __esModule: true,
  default: () => null,
}));
let mockUser: { id: string } | null = { id: "user-1" };
jest.mock("../../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({ user: mockUser }),
}));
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

let renderer: ReturnType<typeof TestRenderer.create> | undefined;
let alertSpy: jest.SpyInstance;
beforeEach(() => {
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  alertSpy.mockRestore();
});

const alertedAfterUpload = async () => {
  let mutate!: (uri: string) => void;
  const Probe = () => {
    mutate = useUploadCustomAvatar({ onSuccess: jest.fn() }).mutate;
    return <Text>probe</Text>;
  };
  await act(async () => {
    renderer = TestRenderer.create(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { mutations: { retry: false, gcTime: Infinity } },
          })
        }
      >
        <Probe />
      </QueryClientProvider>
    );
  });
  await act(async () => {
    mutate("file:///avatar.png");
  });
  return alertSpy.mock.calls.at(-1)?.[1];
};

it.each([
  [
    new ApiError("jwt expired", 401),
    "Your session has expired. Please log in again.",
  ],
  [
    new ApiError("S3 PutObject denied", 500),
    "Unable to upload avatar. Please try again later.",
  ],
])("shows its own copy when the upload fails with %p", async (err, copy) => {
  mockUser = { id: "user-1" };
  (apiFetch as jest.Mock).mockRejectedValue(err);
  expect(await alertedAfterUpload()).toBe(copy);
});

it("shows its own copy when nobody is signed in", async () => {
  mockUser = null;
  expect(await alertedAfterUpload()).toBe("Not authenticated");
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Alert, Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import useRemoveStoryFromLibrary from "./useRemoveStoryFromLibrary";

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
jest.mock("../../../utils/secureTokenStorage", () => ({
  secureTokenStorage: { getAccessToken: jest.fn().mockResolvedValue("token") },
}));
jest.mock("../../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({ user: { id: "user-1" }, isGuest: false }),
}));

const fetchMock = jest.fn();
let client: QueryClient;
let renderer: ReturnType<typeof TestRenderer.create> | undefined;
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
  client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity } },
  });
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  client.clear();
  alertSpy.mockRestore();
  fetchMock.mockReset();
});

const respond = (status: number, body: unknown) =>
  fetchMock.mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => body,
  });

const alertedAfterRemoving = async () => {
  let mutate!: (storyId: string) => void;
  const Probe = () => {
    mutate = useRemoveStoryFromLibrary().mutate;
    return <Text>probe</Text>;
  };
  await act(async () => {
    renderer = TestRenderer.create(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>
    );
  });
  await act(async () => {
    mutate("story-1");
  });
  return alertSpy.mock.calls.at(-1)?.[0];
};

it("does not call a 2xx failure body offline", async () => {
  respond(200, { success: false, message: "Network request failed" });
  expect(await alertedAfterRemoving()).toBe(
    "Failed to remove story from library"
  );
});

it("says offline when fetch itself rejects", async () => {
  fetchMock.mockRejectedValue(new TypeError("Network request failed"));
  expect(await alertedAfterRemoving()).toBe(
    "You appear to be offline. Check your connection and try again."
  );
});

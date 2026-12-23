import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Alert, Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import useSetPreferredVoice from "./useSetPreferredVoice";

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
  default: () => ({ isGuest: false }),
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

const alertedAfterSelecting = async () => {
  let mutate!: (voiceId: string) => void;
  const Probe = () => {
    mutate = useSetPreferredVoice().mutate;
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
    mutate("voice-1");
  });
  return alertSpy.mock.calls.at(-1)?.[1];
};

it.each([
  [
    "a 403 whose body reads like a transport failure",
    403,
    { success: false, message: "Network request failed" },
    "You don't have access to this. Try signing in again.",
  ],
  [
    "a 403 with no message",
    403,
    { success: false },
    "You've already selected a voice. Upgrade to premium to switch voices.",
  ],
  [
    "a 400 with no message",
    400,
    { success: false },
    "Something went wrong. Please try again.",
  ],
  [
    "an HTTP 429",
    429,
    { message: "Throttled" },
    "Too many requests. Please wait a moment and try again.",
  ],
  [
    "an HTTP 500",
    500,
    { message: "Network request failed" },
    "Something went wrong on our end. Please try again shortly.",
  ],
])("alerts the right copy for %s", async (_label, status, body, copy) => {
  respond(status, body);
  expect(await alertedAfterSelecting()).toBe(copy);
});

it("still says offline when the request never got a response", async () => {
  fetchMock.mockRejectedValue(new TypeError("Network request failed"));
  expect(await alertedAfterSelecting()).toBe(
    "You appear to be offline. Check your connection and try again."
  );
});

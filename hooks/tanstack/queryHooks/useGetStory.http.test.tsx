import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { setGuestMode } from "../../../apiFetch";
import { getUserFacingError } from "../../../utils/errorMessages";
import useGetStory from "./useGetStory";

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
jest.mock("../../../components/Icon", () => ({
  __esModule: true,
  default: () => null,
}));
let mockIsGuest = false;
jest.mock("../../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({ user: { id: "user-1" }, isGuest: mockIsGuest }),
}));

const fetchMock = jest.fn();
let client: QueryClient;
let renderer: ReturnType<typeof TestRenderer.create> | undefined;

beforeEach(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  client.clear();
  fetchMock.mockReset();
});

const errorFor = async (status: number, body: unknown) => {
  fetchMock.mockResolvedValue({
    ok: false,
    status,
    statusText: "",
    json: async () => body,
  });
  const Probe = () => {
    useQuery(useGetStory("story-1"));
    return <Text>probe</Text>;
  };
  await act(async () => {
    renderer = TestRenderer.create(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>
    );
  });
  const query = client.getQueryCache().getAll()[0];
  await act(async () => {
    await query.promise?.catch(() => undefined);
  });
  return query.state.error;
};

describe.each([
  ["a parent", false, 403],
  ["a guest", true, 403],
  ["a guest with an expired session", true, 401],
])("useGetStory for %s", (_label, isGuest, status) => {
  beforeEach(() => {
    mockIsGuest = isGuest;
    setGuestMode(isGuest);
  });

  it("does not call a refused story request offline", async () => {
    const error = await errorFor(status, {
      success: false,
      statusCode: status,
      message: "Network request failed",
    });
    expect(getUserFacingError(error)).toBe(
      "You don't have access to this. Try signing in again."
    );
  });
});

it("keeps the story-limit message the limit modal looks for", async () => {
  mockIsGuest = false;
  setGuestMode(false);
  const error = await errorFor(403, { success: false, statusCode: 403 });
  expect(error?.message).toBe(
    "You have reached your story limit. Sign up to continue reading!"
  );
});

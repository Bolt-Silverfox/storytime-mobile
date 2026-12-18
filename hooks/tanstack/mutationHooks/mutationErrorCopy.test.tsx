import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Alert, Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import apiFetch, { ApiError } from "../../../apiFetch";
import {
  useLinkApple,
  useLinkGoogle,
  useUnlinkProvider,
} from "./useLinkAccount";
import useRemoveStoryFromLibrary from "./useRemoveStoryFromLibrary";
import useSetPreferredVoice from "./useSetPreferredVoice";
import useSetStoryProgress from "./UseSetStoryProgress";
import useSubmitFeedback from "./useSubmitFeedback";
import useUpdateNotificationPreferences from "./useUpdateNotificationPreferences";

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
jest.mock("../../../components/Icon", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../apiFetch", () => {
  const actual = jest.requireActual("../../../apiFetch");
  return { __esModule: true, ...actual, default: jest.fn() };
});
jest.mock("../../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({ user: { id: "user-1" }, isGuest: false }),
}));

type Mutation = { mutate: (vars: never) => void };

const hooks: Array<[string, () => Mutation, unknown]> = [
  ["useLinkGoogle", () => useLinkGoogle(), "id-token"],
  ["useLinkApple", () => useLinkApple(), "id-token"],
  ["useUnlinkProvider", () => useUnlinkProvider(), "google"],
  [
    "useSetStoryProgress",
    () => useSetStoryProgress({ storyId: "story-1" }),
    { progress: 10, completed: false },
  ],
  ["useRemoveStoryFromLibrary", () => useRemoveStoryFromLibrary(), "story-1"],
  ["useSetPreferredVoice", () => useSetPreferredVoice(), "voice-1"],
  [
    "useSubmitFeedback",
    () => useSubmitFeedback(),
    { fullname: "A", email: "a@b.co", message: "hi", category: "other" },
  ],
  [
    "useUpdateNotificationPreferences",
    () => useUpdateNotificationPreferences(),
    { push: true },
  ],
];

let client: QueryClient;
let renderer: ReturnType<typeof TestRenderer.create> | undefined;
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: {
      queries: { gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  client.clear();
  alertSpy.mockRestore();
  jest.clearAllMocks();
});

const runWith = async (
  useHook: () => Mutation,
  vars: unknown,
  thrown: unknown
) => {
  (apiFetch as jest.Mock).mockRejectedValue(thrown);
  let mutation!: Mutation;
  const Probe = () => {
    mutation = useHook();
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
    mutation.mutate(vars as never);
  });
  return alertSpy.mock.calls.at(-1)?.at(-1);
};

it.each(hooks)(
  "%s shows server copy, not offline copy, for an HTTP 500",
  async (_name, useHook, vars) => {
    expect(
      await runWith(useHook, vars, new ApiError("Network request failed", 500))
    ).toBe("Something went wrong on our end. Please try again shortly.");
  }
);

it.each(hooks)(
  "%s still says offline for a transport failure",
  async (_name, useHook, vars) => {
    expect(
      await runWith(useHook, vars, new TypeError("Network request failed"))
    ).toBe("You appear to be offline. Check your connection and try again.");
  }
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { SubscriptionPlan } from "../../types";
import useSubscribeIAP from "./useSubscribeIAP";
import useUnauthSubscribeIAP from "./useUnauthSubscribeIAP";

const mockIAP = {
  connected: true,
  subscriptions: [],
  fetchProducts: jest.fn(),
  requestPurchase: jest.fn(),
  finishTransaction: jest.fn(),
};
jest.mock("expo-iap", () => ({
  ErrorCode: {},
  useIAP: () => mockIAP,
}));
jest.mock("../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({ user: { id: "user-1" } }),
}));
jest.mock("../../utils/logger", () => ({
  iapLogger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));
jest.mock("../../components/Icon", () => ({
  __esModule: true,
  default: () => null,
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

type Purchase = { handlePurchase: () => Promise<void>; errorMessage: string };

let renderer: ReturnType<typeof TestRenderer.create> | undefined;
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
});

const messageAfterPurchase = async (
  useHook: (plan: SubscriptionPlan) => Purchase,
  plan: SubscriptionPlan
) => {
  let state!: Purchase;
  const Probe = () => {
    state = useHook(plan);
    return <Text>probe</Text>;
  };
  await act(async () => {
    renderer = TestRenderer.create(
      <QueryClientProvider client={new QueryClient()}>
        <Probe />
      </QueryClientProvider>
    );
  });
  await act(async () => {
    await state.handlePurchase();
  });
  return state.errorMessage;
};

describe.each([
  ["useSubscribeIAP", (plan: SubscriptionPlan) => useSubscribeIAP(plan)],
  [
    "useUnauthSubscribeIAP",
    (plan: SubscriptionPlan) => useUnauthSubscribeIAP(plan),
  ],
])("%s", (_name, useHook) => {
  it.each([
    [undefined, "Select a valid plan"],
    ["Monthly", "Subscription not found, retry."],
  ])("shows its own copy for plan %p", async (plan, copy) => {
    expect(await messageAfterPurchase(useHook, plan as SubscriptionPlan)).toBe(
      copy
    );
  });
});

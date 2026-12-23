import TestRenderer, { act } from "react-test-renderer";
import { ApiError } from "../../apiFetch";
import { Platform, Text, TextInput, TouchableOpacity } from "react-native";
import { ERROR_MESSAGES } from "../../constants/ui";

type MutateOptions<T> = {
  onSuccess?: (data: T) => void;
  onError?: (err: Error) => void;
};

let mockValidate: (opts: MutateOptions<unknown>) => void;
let mockRedeem: (opts: MutateOptions<unknown>) => void;

jest.mock("../../hooks/tanstack/mutationHooks/useCoupon", () => ({
  useValidateCoupon: () => ({
    isPending: false,
    mutate: (_code: string, opts: MutateOptions<unknown>) => mockValidate(opts),
  }),
  useRedeemCoupon: () => ({
    isPending: false,
    mutate: (_code: string, opts: MutateOptions<unknown>) => mockRedeem(opts),
  }),
}));
jest.mock("../../hooks/others/useSubscribeIAP", () => ({
  __esModule: true,
  default: () => ({
    isLoading: false,
    errorMessage: null,
    subscriptions: [],
    handlePurchase: jest.fn(),
    getPlanName: () => "",
  }),
}));
jest.mock("../../hooks/others/useRestorePurchases", () => ({
  __esModule: true,
  default: () => ({
    handleRestore: jest.fn(),
    isRestoring: false,
    error: null,
    restoredCount: 0,
  }),
}));
jest.mock("../../hooks/others/useParentalGate", () => ({
  __esModule: true,
  default: () => ({ visible: false, request: jest.fn(), close: jest.fn() }),
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
}));
jest.mock("../../theme/ThemeContext", () => ({
  useTheme: () => ({ tokens: { textBody: "grey" }, isDark: false }),
}));
jest.mock("../SubscriptionOptions", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../modals/ParentalGateModal", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../UI/CustomButton", () => {
  const { Text: RNText, TouchableOpacity: Button } =
    jest.requireActual("react-native");
  return {
    __esModule: true,
    default: ({ text, onPress }: { text: string; onPress: () => void }) => (
      <Button onPress={onPress}>
        <RNText>{text}</RNText>
      </Button>
    ),
  };
});
jest.mock("@expo/vector-icons/FontAwesome5", () => ({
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

Platform.OS = "android";
const UnsubscribedUserComponent =
  require("./UnsubscribedUserComponent").default;

const LEAK = "Coupon code has expired for tenant 9";

let tree: ReturnType<typeof TestRenderer.create>;
type Instance = typeof tree.root;

const shownText = () =>
  tree.root
    .findAllByType(Text)
    .map((t: Instance) => [t.props.children].flat().join(""));

const press = (label: string) =>
  act(() => {
    tree.root
      .findAllByType(TouchableOpacity)
      .find((b: Instance) =>
        b
          .findAllByType(Text)
          .some((t: Instance) =>
            [t.props.children].flat().join("").startsWith(label)
          )
      )!
      .props.onPress();
  });

beforeEach(() => {
  act(() => {
    tree = TestRenderer.create(<UnsubscribedUserComponent />);
  });
  press("Have a coupon code?");
  act(() => {
    tree.root.findByType(TextInput).props.onChangeText("SUMMER25");
  });
});

it("does not show a non-coupon server message when validation fails", () => {
  mockValidate = (opts) => opts.onError?.(new Error(LEAK));
  press("Check");
  expect(shownText()).not.toContain(LEAK);
  expect(shownText()).toContain(ERROR_MESSAGES.coupon.applyFailed);
});

it("does not show a non-coupon server message when redemption fails", () => {
  mockValidate = (opts) =>
    opts.onSuccess?.({ valid: true, freeDays: 7, message: "Valid coupon" });
  mockRedeem = (opts) => opts.onError?.(new Error(LEAK));
  press("Check");
  press("Redeem");
  expect(shownText()).not.toContain(LEAK);
  expect(shownText()).toContain(ERROR_MESSAGES.coupon.applyFailed);
});

it.each([
  "Invalid email or password",
  "Your session has expired. Please log in again.",
])(
  "replaces %j, allowlisted elsewhere but not a coupon message, with the coupon fallback",
  (message) => {
    mockValidate = (opts) => opts.onError?.(new Error(message));
    press("Check");
    expect(shownText()).not.toContain(message);
    expect(shownText()).toContain(ERROR_MESSAGES.coupon.applyFailed);
  }
);

it("shows the backend's coupon message verbatim", () => {
  mockValidate = (opts) => opts.onError?.(new Error("This coupon has expired"));
  press("Check");
  expect(shownText()).toContain("This coupon has expired");
});

const OFFLINE =
  "You appear to be offline. Check your connection and try again.";
const httpError = () => new ApiError("Network request failed", 500);

it("does not call a failed validation offline when the server answered", () => {
  mockValidate = (opts) => opts.onError?.(httpError());
  press("Check");
  expect(shownText()).not.toContain(OFFLINE);
  expect(shownText()).toContain(ERROR_MESSAGES.coupon.applyFailed);
});

it("does not call a failed redemption offline when the server answered", () => {
  mockValidate = (opts) =>
    opts.onSuccess?.({ valid: true, freeDays: 7, message: "Valid coupon" });
  mockRedeem = (opts) => opts.onError?.(httpError());
  press("Check");
  press("Redeem");
  expect(shownText()).not.toContain(OFFLINE);
  expect(shownText()).toContain(ERROR_MESSAGES.coupon.applyFailed);
});

it("says offline when the request never reached the server", () => {
  mockValidate = (opts) =>
    opts.onError?.(new TypeError("Network request failed"));
  press("Check");
  expect(shownText()).toContain(OFFLINE);
});

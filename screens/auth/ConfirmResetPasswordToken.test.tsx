import TestRenderer, { act } from "react-test-renderer";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StyleSheet, Text, useWindowDimensions } from "react-native";
import { lightTokens } from "../../theme/tokens";
import ConfirmResetPasswordTokenScreen, {
  RESET_CODE_LENGTH,
} from "./ConfirmResetPasswordToken";

const mockValidatePasswordReset = jest.fn();
const mockRequestPasswordReset = jest.fn();
const mockResendVerificationEmail = jest.fn();
const mockNavigate = jest.fn();

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
  useRoute: () => ({ params: { email: "parent@example.com" } }),
}));
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({
    isLoading: false,
    validatePasswordReset: mockValidatePasswordReset,
    requestPasswordReset: mockRequestPasswordReset,
    resendVerificationEmail: mockResendVerificationEmail,
  }),
}));
jest.mock("../../styles", () => {
  const actual = jest.requireActual("../../styles");
  const { lightTokens: tokens } = jest.requireActual("../../theme/tokens");
  return {
    ...actual,
    useDefaultStyles: () => actual.makeDefaultStyles(tokens),
  };
});
jest.mock("../../theme/ThemeContext", () => ({
  useTheme: () => ({ tokens: { link: "blue" }, isDark: false }),
}));
jest.mock("../../components/UI/SafeAreaWrapper", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("../../utils/utils", () => ({ formatTime: () => "0:00" }));
jest.mock("../../components/PageTitle", () => ({
  __esModule: true,
  default: () => null,
}));

const mockWidth = (width: number) =>
  (useWindowDimensions as jest.Mock).mockReturnValue({
    width,
    height: 800,
    scale: 2,
    fontScale: 1,
  });

const screenPadding = () => {
  const { makeDefaultStyles } = jest.requireActual("../../styles");
  const screen = StyleSheet.flatten(makeDefaultStyles(lightTokens).screen);
  return 2 * screen.paddingHorizontal;
};

let tree: ReturnType<typeof TestRenderer.create>;
type Instance = typeof tree.root;

const renderScreen = () => {
  act(() => {
    tree = TestRenderer.create(<ConfirmResetPasswordTokenScreen />);
  });
};
const enterCode = (code: string) =>
  act(() => {
    const input = tree.root.findByProps({ testID: "otp-input-hidden" });
    const { maxLength } = input.props;
    input.props.onChangeText(
      maxLength == null ? code : code.slice(0, maxLength)
    );
  });
const pressVerify = () => {
  const label = tree.root.find(
    (n: Instance) => n.props.children === "Verify Email"
  );
  let node: Instance | null = label;
  while (node && typeof node.type !== "string") node = node.parent;
  while (node && !node.props.onClick) node = node.parent;
  act(() => node!.props.onClick({ stopPropagation: jest.fn() }));
};
const boxes = () =>
  tree.root.findAll(
    (n: Instance) =>
      n.props.testID === "otp-input" && typeof n.type === "string"
  );
const boxText = () =>
  boxes()
    .map((box: Instance) =>
      box
        .findAllByType(Text)
        .map((t: Instance) => t.props.children ?? "")
        .join("")
    )
    .join("");
const hiddenValue = () =>
  tree.root.findByProps({ testID: "otp-input-hidden" }).props.value;
const rowWidth = () => {
  const box = StyleSheet.flatten(boxes()[0].props.style);
  return RESET_CODE_LENGTH * (box.width + 2 * box.marginHorizontal);
};

describe("reset code entry", () => {
  afterEach(() => act(() => tree.unmount()));
  beforeEach(() => {
    mockValidatePasswordReset.mockReset();
    mockNavigate.mockReset();
    mockWidth(375);
  });

  it("renders eight boxes", () => {
    renderScreen();
    expect(boxes()).toHaveLength(8);
  });

  it.each([
    ["123456", "123456"],
    ["12345678", "12345678"],
    ["01234567", "01234567"],
    ["123456 ", "123456"],
    ["123456\n", "123456"],
    [" 12345678 ", "12345678"],
    ["1234 5678", "12345678"],
    ["1234-5678", "12345678"],
    ["1 2 3 4 5 6 7 8", "12345678"],
    ["123 456", "123456"],
  ])("submits %j as %s", (typed, expected) => {
    renderScreen();
    enterCode(typed);
    pressVerify();
    expect(mockValidatePasswordReset).toHaveBeenCalledTimes(1);
    const args = mockValidatePasswordReset.mock.calls[0][0];
    expect(args.token).toBe(expected);
    expect(typeof args.token).toBe("string");
    args.onSuccess();
    expect(mockNavigate).toHaveBeenCalledWith("auth", {
      screen: "inputNewPassword",
      params: { email: "parent@example.com", token: expected },
    });
  });

  it.each([
    "",
    "12345",
    "1234567",
    "12a45b",
    "abcdef",
    "123456789",
    "1234 56789",
    "1234-5678-9",
  ])("does not submit %j", (typed) => {
    renderScreen();
    enterCode(typed);
    pressVerify();
    expect(mockValidatePasswordReset).not.toHaveBeenCalled();
  });

  it.each([300, 320, 360, 414])(
    "fits the code row inside a %ipt wide screen",
    (width) => {
      mockWidth(width);
      renderScreen();
      expect(rowWidth()).toBeLessThanOrEqual(width - screenPadding());
    }
  );

  it.each([
    [" 12345678", "12345678"],
    ["1234 5678", "12345678"],
    ["12a345b6", "123456"],
    ["123456 ", "123456"],
  ])("shows %j in the boxes as %s", (typed, expected) => {
    renderScreen();
    enterCode(typed);
    expect(boxText()).toBe(expected);
    expect(hiddenValue()).toBe(expected);
    pressVerify();
    expect(mockValidatePasswordReset).toHaveBeenCalledTimes(1);
    expect(mockValidatePasswordReset.mock.calls[0][0].token).toBe(expected);
  });

  it("ignores a ninth digit typed after a full code", () => {
    renderScreen();
    enterCode("12345678");
    enterCode("123456789");
    expect(boxText()).toBe("12345678");
    expect(hiddenValue()).toBe("12345678");
    pressVerify();
    expect(mockValidatePasswordReset.mock.calls[0][0].token).toBe("12345678");
  });

  it("keeps accepting digits after a trailing space was stripped", () => {
    renderScreen();
    enterCode("123456 ");
    enterCode(`${hiddenValue()}7`);
    expect(boxText()).toBe("1234567");
    pressVerify();
    expect(mockValidatePasswordReset).not.toHaveBeenCalled();
    enterCode(`${hiddenValue()}8`);
    expect(boxText()).toBe("12345678");
    pressVerify();
    expect(mockValidatePasswordReset.mock.calls[0][0].token).toBe("12345678");
  });
});

describe("resend code", () => {
  afterEach(() => act(() => tree.unmount()));
  beforeEach(() => {
    mockRequestPasswordReset.mockReset();
    mockResendVerificationEmail.mockReset();
    (AsyncStorage.setItem as jest.Mock).mockClear();
    mockWidth(375);
  });

  const pressResend = () =>
    act(() => {
      tree.root
        .find((n: Instance) => n.props.children === "Resend OTP")
        .props.onPress();
    });
  const hasText = (text: string) =>
    tree.root.findAll((n: Instance) => n.props.children === text).length > 0;

  it("requests a new reset code for the same email", async () => {
    renderScreen();
    await act(async () => {});
    pressResend();
    expect(mockResendVerificationEmail).not.toHaveBeenCalled();
    expect(mockRequestPasswordReset).toHaveBeenCalledTimes(1);
    expect(mockRequestPasswordReset.mock.calls[0][0].email).toBe(
      "parent@example.com"
    );
  });

  it("restarts the countdown and confirms only after the request succeeds", async () => {
    renderScreen();
    await act(async () => {});
    (AsyncStorage.setItem as jest.Mock).mockClear();
    pressResend();
    expect(hasText("Otp resent successfully")).toBe(false);
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    await act(async () => {
      await mockRequestPasswordReset.mock.calls[0][0].onSuccess();
    });
    expect(hasText("Otp resent successfully")).toBe(true);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      "reset_password_otp_expiry",
      expect.any(String)
    );
  });

  it("shows the request error through the screen error callback", async () => {
    renderScreen();
    await act(async () => {});
    pressResend();
    act(() => {
      mockRequestPasswordReset.mock.calls[0][0].setErrorCb("Too many requests");
    });
    expect(hasText("Too many requests")).toBe(true);
    expect(hasText("Otp resent successfully")).toBe(false);
  });
});

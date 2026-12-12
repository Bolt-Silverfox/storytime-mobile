import TestRenderer, { act } from "react-test-renderer";
import { TextInput } from "react-native";
import ResetPasswordScreen from "./ResetPasswordScreen";

const mockResetPassword = jest.fn();

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: jest.fn(), reset: jest.fn() }),
}));
jest.mock("../../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({
    isLoading: false,
    resetPassword: mockResetPassword,
    user: { email: "parent@example.com" },
  }),
}));
jest.mock("../../../styles", () => {
  const actual = jest.requireActual("../../../styles");
  const { lightTokens: tokens } = jest.requireActual("../../../theme/tokens");
  return {
    ...actual,
    useDefaultStyles: () => actual.makeDefaultStyles(tokens),
  };
});
jest.mock("../../../theme/ThemeContext", () => ({
  useTheme: () => ({ tokens: { textBody: "grey" }, isDark: false }),
}));
jest.mock("../../../components/UI/SafeAreaWrapper", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("../../../components/PageTitle", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../components/UI/SuccessScreen", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../components/Icon", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../components/LoadingOverlay", () => ({
  __esModule: true,
  default: () => null,
}));

let tree: ReturnType<typeof TestRenderer.create>;
type Instance = typeof tree.root;

const typeInto = (placeholder: string, text: string) =>
  act(() => {
    tree.root
      .findAllByType(TextInput)
      .find((input: Instance) => input.props.placeholder === placeholder)!
      .props.onChangeText(text);
  });

const submit = async () => {
  const button = tree.root.find(
    (n: Instance) =>
      n.props.text === "Reset Password" && typeof n.props.onPress === "function"
  );
  await act(async () => {
    await button.props.onPress();
  });
};

beforeEach(() => {
  mockResetPassword.mockReset();
  act(() => {
    tree = TestRenderer.create(<ResetPasswordScreen />);
  });
});

afterEach(() => act(() => tree.unmount()));

describe("profile password reset", () => {
  it("sends the trimmed code that passed validation", async () => {
    typeInto("Enter token", " 012345 ");
    typeInto("Enter new password", "Secret123!");
    typeInto("Confirm new password", "Secret123!");
    await submit();
    expect(mockResetPassword).toHaveBeenCalledTimes(1);
    expect(mockResetPassword.mock.calls[0][0]).toMatchObject({
      email: "parent@example.com",
      token: "012345",
      newPassword: "Secret123!",
    });
  });

  it("does not send a code that fails validation", async () => {
    typeInto("Enter token", " 01234 ");
    typeInto("Enter new password", "Secret123!");
    typeInto("Confirm new password", "Secret123!");
    await submit();
    expect(mockResetPassword).not.toHaveBeenCalled();
  });
});

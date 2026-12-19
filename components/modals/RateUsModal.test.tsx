import { Modal } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import RateUsModal from "./RateUsModal";

jest.mock("@expo/vector-icons/FontAwesome5", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../theme/ThemeContext", () => ({
  useTheme: () => ({ tokens: {}, isDark: false }),
}));
jest.mock("../../hooks/useModalPresentationGate", () => ({
  __esModule: true,
  default: () => true,
}));

it("reports when the native modal is shown", () => {
  const onShown = jest.fn();
  let renderer!: ReturnType<typeof TestRenderer.create>;
  act(() => {
    renderer = TestRenderer.create(
      <RateUsModal
        visible
        onRate={jest.fn()}
        onSendFeedback={jest.fn()}
        onDismiss={jest.fn()}
        onCancel={jest.fn()}
        onShown={onShown}
      />
    );
  });
  expect(onShown).not.toHaveBeenCalled();
  act(() => renderer.root.findByType(Modal).props.onShow());
  expect(onShown).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
});

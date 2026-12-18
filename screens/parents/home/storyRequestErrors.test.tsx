import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { ApiError } from "../../../apiFetch";
import CreateStoryScreen from "./CreateStoryScreen";
import GenerationProgressScreen from "./GenerationProgressScreen";

type MutateOptions = { onError?: (err: unknown) => void };

let mockFail: (opts: MutateOptions) => void;
let mockSse: Record<string, unknown>;
let mockStatusQuery: { data?: unknown; isError: boolean; error: unknown };

jest.mock(
  "../../../hooks/tanstack/mutationHooks/useGenerateStoryAsync",
  () => ({
    __esModule: true,
    default: () => ({
      isPending: false,
      mutate: (_input: unknown, opts: MutateOptions) => mockFail(opts),
    }),
  })
);
jest.mock("../../../hooks/tanstack/mutationHooks/useCancelStoryJob", () => ({
  __esModule: true,
  default: () => ({
    isPending: false,
    mutate: (_jobId: string, opts: MutateOptions) => mockFail(opts),
  }),
}));
jest.mock("../../../hooks/tanstack/queryHooks/useStoryJobStatus", () => ({
  __esModule: true,
  default: () => mockStatusQuery,
}));
jest.mock("../../../hooks/tanstack/queryHooks/useStoryJobResult", () => ({
  __esModule: true,
  default: () => ({ data: undefined, isError: false, error: null }),
}));
jest.mock("../../../hooks/useStoryJobSSE", () => ({
  __esModule: true,
  default: () => mockSse,
}));
jest.mock("../../../contexts/AuthContext", () => ({
  __esModule: true,
  default: () => ({ isGuest: false }),
}));
jest.mock("../../../contexts/ToastContext", () => ({
  __esModule: true,
  default: () => ({ notify: jest.fn() }),
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
  useRoute: () => ({ params: { jobId: "job-1" } }),
}));
jest.mock("../../../theme/ThemeContext", () => ({
  useTheme: () => ({ tokens: { textStrong: "black" }, isDark: false }),
}));
jest.mock("../../../components/UI/SafeAreaWrapper", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("../../../components/UI/CustomButton", () => {
  const { Text: RNText } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: ({ text, onPress }: { text: string; onPress: () => void }) => (
      <RNText onPress={onPress}>{text}</RNText>
    ),
  };
});
jest.mock("@expo/vector-icons/Feather", () => ({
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

const SERVER = "Something went wrong on our end. Please try again shortly.";
const OFFLINE =
  "You appear to be offline. Check your connection and try again.";

const wrapped = (cause: unknown) =>
  new Error(cause instanceof Error ? cause.message : String(cause), { cause });

let tree: ReturnType<typeof TestRenderer.create>;
type Instance = typeof tree.root;

const texts = () =>
  tree.root
    .findAllByType(Text)
    .map((t: Instance) => [t.props.children].flat().join(""));

const press = (label: string) =>
  act(() => {
    tree.root
      .findAllByType(Text)
      .find((t: Instance) => t.props.children === label)!
      .props.onPress();
  });

beforeEach(() => {
  mockSse = { status: "pending", progress: 0, sseFailed: true };
  mockStatusQuery = { data: undefined, isError: false, error: null };
});

afterEach(() => {
  act(() => tree.unmount());
});

describe.each([
  ["CreateStoryScreen", () => <CreateStoryScreen />, "Generate"],
  [
    "GenerationProgressScreen cancel",
    () => <GenerationProgressScreen />,
    "Cancel",
  ],
])("%s request errors", (_name, render, button) => {
  it.each([
    [new ApiError("Network request failed", 500), SERVER],
    [new TypeError("Network request failed"), OFFLINE],
  ])("classifies the wrapped error %p", (cause, copy) => {
    mockFail = (opts) => opts.onError?.(wrapped(cause));
    act(() => {
      tree = TestRenderer.create(render());
    });
    press(button);
    expect(texts()).toContain(copy);
  });
});

describe("GenerationProgressScreen poll errors", () => {
  it("classifies a failed status request by its cause", () => {
    mockStatusQuery = {
      data: undefined,
      isError: true,
      error: wrapped(new ApiError("Network request failed", 500)),
    };
    act(() => {
      tree = TestRenderer.create(<GenerationProgressScreen />);
    });
    expect(texts()).toContain(SERVER);
  });

  it("still sanitises the job's own error text as a string", () => {
    mockStatusQuery = {
      data: { status: "failed", error: "Prisma P2002 at worker.ts:12" },
      isError: false,
      error: null,
    };
    act(() => {
      tree = TestRenderer.create(<GenerationProgressScreen />);
    });
    expect(texts()).toContain(
      "Something went wrong while creating your story."
    );
  });
});

describe("GenerationProgressScreen progress text", () => {
  const DEFAULT_PROGRESS =
    "Our AI is busy writing something magical. This can take a little while.";

  it.each([
    ["live", "Recording narration...", "Recording narration..."],
    ["live", "Prisma P2002 at worker.ts:12", DEFAULT_PROGRESS],
    ["polled", "Saving your story...", "Saving your story..."],
    ["polled", "ECONNREFUSED 10.0.0.4:6379", DEFAULT_PROGRESS],
  ])("shows %s progress %p as %p", (source, message, shown) => {
    if (source === "live") {
      mockSse = {
        status: "processing",
        progress: 40,
        sseFailed: false,
        progressMessage: message,
      };
    } else {
      mockStatusQuery = {
        data: { status: "processing", progress: 40, progressMessage: message },
        isError: false,
        error: null,
      };
    }
    act(() => {
      tree = TestRenderer.create(<GenerationProgressScreen />);
    });
    expect(texts()).toContain(shown);
  });
});

import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import useRateUs, { RateUsProvider } from "./RateUsContext";

type ModalProps = {
  visible: boolean;
  onCancel: () => void;
  onDismiss: () => void;
};

let mockModalProps: ModalProps;
let mockRouteKey = "storyDetails-1";

jest.mock("../components/modals/RateUsModal", () => ({
  __esModule: true,
  default: (props: ModalProps) => {
    mockModalProps = props;
    return null;
  },
}));
jest.mock("./AuthContext", () => ({
  __esModule: true,
  default: () => ({ user: { id: "user-1" } }),
}));
jest.mock("../hooks/tanstack/queryHooks/useGetUserProfile", () => ({
  __esModule: true,
  default: () => ({ data: { hasRatedApp: false, rateAppDismissedAt: null } }),
}));
jest.mock("../hooks/tanstack/mutationHooks/useMarkAppRated", () => ({
  __esModule: true,
  default: () => ({ mutate: jest.fn() }),
}));
jest.mock("../hooks/tanstack/mutationHooks/useDismissAppRating", () => ({
  __esModule: true,
  default: () => ({ mutate: jest.fn() }),
}));
jest.mock("../utils/rateUsStorage", () => ({
  getFinishedStoryCount: jest.fn(() => mockFinishedCount()),
}));
let mockFinishedCount: () => Promise<number> = () => Promise.resolve(1);
jest.mock("../utils/storeLinks", () => ({ openStoreForRating: jest.fn() }));

const navigationRef = {
  isReady: () => true,
  navigate: jest.fn(),
  getCurrentRoute: () => ({ key: mockRouteKey }),
};

let ctx: ReturnType<typeof useRateUs>;
const Probe = () => {
  ctx = useRateUs();
  return <Text>probe</Text>;
};

let renderer: ReturnType<typeof TestRenderer.create> | undefined;

beforeEach(() => {
  mockRouteKey = "storyDetails-1";
  mockFinishedCount = () => Promise.resolve(1);
  act(() => {
    renderer = TestRenderer.create(
      <RateUsProvider navigationRef={navigationRef as never}>
        <Probe />
      </RateUsProvider>
    );
  });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
});

const startReading = async (goToStory: () => void) => {
  let shown = false;
  await act(async () => {
    shown = await ctx.maybePromptRateUs(goToStory);
  });
  if (!shown) goToStory();
};

it("opens the story once, after the prompt closes", async () => {
  const goToStory = jest.fn();
  await startReading(goToStory);
  expect(goToStory).not.toHaveBeenCalled();
  act(() => mockModalProps.onCancel());
  expect(goToStory).toHaveBeenCalledTimes(1);
});

it("opens only the latest story when Start Reading is pressed twice before the prompt shows", async () => {
  const first = jest.fn();
  const second = jest.fn();
  await startReading(first);
  await startReading(second);
  expect(first).not.toHaveBeenCalled();
  expect(second).not.toHaveBeenCalled();
  act(() => mockModalProps.onDismiss());
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

it("drops the queued story when the reader has left the screen that asked", async () => {
  const goToStory = jest.fn();
  await startReading(goToStory);
  mockRouteKey = "home-1";
  act(() => mockModalProps.onCancel());
  expect(goToStory).not.toHaveBeenCalled();
});

it("drops the queued story when the provider unmounts", async () => {
  const goToStory = jest.fn();
  await startReading(goToStory);
  const { onCancel } = mockModalProps;
  act(() => renderer?.unmount());
  renderer = undefined;
  onCancel();
  expect(goToStory).not.toHaveBeenCalled();
});

it("does not replay a story the reader already opened while the prompt was being decided", async () => {
  let release!: (count: number) => void;
  mockFinishedCount = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const first = jest.fn(() => {
    mockRouteKey = "readStory-1";
  });
  const second = jest.fn(() => {
    mockRouteKey = "readStory-1";
  });
  let firstShown = false;
  const pending = ctx.maybePromptRateUs(first).then((shown) => {
    firstShown = shown;
  });
  await startReading(second);
  expect(second).toHaveBeenCalledTimes(1);
  await act(async () => {
    release(1);
    await pending;
  });
  if (!firstShown) first();
  act(() => mockModalProps.onCancel());
  expect(first).not.toHaveBeenCalled();
});

import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import useRateUs, { RateUsProvider } from "./RateUsContext";

type ModalProps = {
  visible: boolean;
  onRate: () => void;
  onSendFeedback: () => void;
  onCancel: () => void;
  onDismiss: () => void;
  onShown: () => void;
};

let mockModalProps: ModalProps;
let mockRouteKey = "storyDetails-1";
const mockMarkAppRated = jest.fn();
const mockDismissAppRating = jest.fn();
const stateListeners = new Set<() => void>();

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
  default: () => ({ mutate: mockMarkAppRated }),
}));
jest.mock("../hooks/tanstack/mutationHooks/useDismissAppRating", () => ({
  __esModule: true,
  default: () => ({ mutate: mockDismissAppRating }),
}));
jest.mock("../utils/rateUsStorage", () => ({
  getFinishedStoryCount: jest.fn(() => mockFinishedCount()),
}));
let mockFinishedCount: () => Promise<number> = () => Promise.resolve(1);
const mockOpenStore = jest.fn();
jest.mock("../utils/storeLinks", () => ({
  openStoreForRating: () => mockOpenStore(),
}));

const navigationRef = {
  isReady: () => true,
  navigate: jest.fn(),
  getCurrentRoute: () => ({ key: mockRouteKey }),
  addListener: (_event: "state", listener: () => void) => {
    stateListeners.add(listener);
    return () => stateListeners.delete(listener);
  },
};

const navigateTo = (routeKey: string) =>
  act(() => {
    mockRouteKey = routeKey;
    stateListeners.forEach((listener) => listener());
  });

let ctx: ReturnType<typeof useRateUs>;
const Probe = () => {
  ctx = useRateUs();
  return <Text>probe</Text>;
};

let renderer: ReturnType<typeof TestRenderer.create> | undefined;

beforeEach(() => {
  jest.clearAllMocks();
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

it("withdraws the prompt when the reader leaves the story screen before it is shown", async () => {
  const goToStory = jest.fn();
  await startReading(goToStory);
  expect(mockModalProps.visible).toBe(true);
  navigateTo("home-1");
  expect(mockModalProps.visible).toBe(false);
  expect(goToStory).not.toHaveBeenCalled();
  expect(mockMarkAppRated).not.toHaveBeenCalled();
  expect(mockDismissAppRating).not.toHaveBeenCalled();
});

it("keeps the prompt while the reader stays on the story screen", async () => {
  const goToStory = jest.fn();
  await startReading(goToStory);
  navigateTo("storyDetails-1");
  expect(mockModalProps.visible).toBe(true);
  act(() => mockModalProps.onDismiss());
  expect(mockDismissAppRating).toHaveBeenCalledTimes(1);
  expect(goToStory).toHaveBeenCalledTimes(1);
});

it("goes straight to the story after a prompt that was shown is withdrawn", async () => {
  await startReading(jest.fn());
  act(() => mockModalProps.onShown());
  navigateTo("home-1");
  const next = jest.fn();
  await startReading(next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(mockModalProps.visible).toBe(false);
});

it("never shows the prompt when the reader left while it was being decided", async () => {
  let release!: (count: number) => void;
  mockFinishedCount = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const goToStory = jest.fn();
  const pending = ctx.maybePromptRateUs(goToStory);
  mockRouteKey = "home-1";
  await act(async () => {
    release(1);
    await pending;
  });
  expect(mockModalProps.visible).toBe(false);
  expect(goToStory).not.toHaveBeenCalled();
});

describe("records nothing when the reader is no longer on the story screen", () => {
  const leaveUnobserved = async (goToStory: () => void) => {
    await startReading(goToStory);
    mockRouteKey = "home-1";
  };

  it("on rate", async () => {
    const goToStory = jest.fn();
    await leaveUnobserved(goToStory);
    act(() => mockModalProps.onRate());
    expect(mockOpenStore).not.toHaveBeenCalled();
    expect(mockMarkAppRated).not.toHaveBeenCalled();
    expect(mockModalProps.visible).toBe(false);
    expect(goToStory).not.toHaveBeenCalled();
  });

  it("on not now", async () => {
    await leaveUnobserved(jest.fn());
    act(() => mockModalProps.onDismiss());
    expect(mockDismissAppRating).not.toHaveBeenCalled();
    expect(mockModalProps.visible).toBe(false);
  });

  it("on send feedback", async () => {
    await leaveUnobserved(jest.fn());
    act(() => mockModalProps.onSendFeedback());
    expect(mockDismissAppRating).not.toHaveBeenCalled();
    expect(navigationRef.navigate).not.toHaveBeenCalled();
    expect(mockModalProps.visible).toBe(false);
  });
});

const deferFinishedCount = () => {
  let release!: (count: number) => void;
  mockFinishedCount = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  return (count: number) => release(count);
};

const startReadingWhileLeaving = async (
  goToStory: () => void,
  finishedCount: number
) => {
  const release = deferFinishedCount();
  let shown = false;
  const pending = ctx.maybePromptRateUs(goToStory).then((result) => {
    shown = result;
  });
  mockRouteKey = "home-1";
  await act(async () => {
    release(finishedCount);
    await pending;
  });
  if (!shown) goToStory();
};

describe("when the reader leaves before eligibility resolves", () => {
  it("does not open the story or the prompt", async () => {
    const goToStory = jest.fn();
    await startReadingWhileLeaving(goToStory, 1);
    expect(goToStory).not.toHaveBeenCalled();
    expect(mockModalProps.visible).toBe(false);
  });

  it("does not open the story when the reader was not eligible either", async () => {
    const goToStory = jest.fn();
    await startReadingWhileLeaving(goToStory, 0);
    expect(goToStory).not.toHaveBeenCalled();
  });

  it("keeps the session's prompt for the next Start Reading", async () => {
    await startReadingWhileLeaving(jest.fn(), 1);
    mockRouteKey = "storyDetails-2";
    mockFinishedCount = () => Promise.resolve(1);
    const next = jest.fn();
    await startReading(next);
    expect(mockModalProps.visible).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });
});

it("offers the prompt again after one withdrawn before it was shown", async () => {
  await startReading(jest.fn());
  navigateTo("home-1");
  mockRouteKey = "storyDetails-2";
  const next = jest.fn();
  await startReading(next);
  expect(mockModalProps.visible).toBe(true);
  expect(next).not.toHaveBeenCalled();
});

it("never runs a withdrawn request's story, even back on its screen", async () => {
  const goToStory = jest.fn();
  await startReading(goToStory);
  navigateTo("home-1");
  navigateTo("storyDetails-1");
  act(() => mockModalProps.onCancel());
  expect(goToStory).not.toHaveBeenCalled();
});

it("offers a re-armed prompt again when it is withdrawn before being shown", async () => {
  await startReading(jest.fn());
  act(() => mockModalProps.onShown());
  act(() => mockModalProps.onRate());
  const [, { onError }] = mockMarkAppRated.mock.calls[0];
  act(() => onError());
  await startReading(jest.fn());
  expect(mockModalProps.visible).toBe(true);
  navigateTo("home-1");
  mockRouteKey = "storyDetails-2";
  const next = jest.fn();
  await startReading(next);
  expect(mockModalProps.visible).toBe(true);
  expect(next).not.toHaveBeenCalled();
});

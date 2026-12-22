import TestRenderer, { act } from "react-test-renderer";
import useModalPresentationGate, {
  useScreenTransitionTracking,
} from "./useModalPresentationGate";

const MOUNT_WAIT_MS = 600;
const HARD_CAP_MS = 3000;

type Emitter = Parameters<typeof useScreenTransitionTracking>[0];

const createScreen = () => {
  const listeners = new Map<string, Set<() => void>>();
  const navigation = {
    addListener: (type: string, callback: () => void) => {
      const set = listeners.get(type) ?? new Set();
      set.add(callback);
      listeners.set(type, set);
      return () => set.delete(callback);
    },
  };
  return {
    navigation: navigation as unknown as Emitter,
    emit: (type: string) =>
      act(() => {
        for (const callback of [...(listeners.get(type) ?? [])]) callback();
      }),
  };
};

const TrackingScreen = ({ navigation }: { navigation: Emitter }) => {
  useScreenTransitionTracking(navigation);
  return null;
};

let renderers: ReturnType<typeof TestRenderer.create>[] = [];

const mount = (element: React.ReactElement) => {
  let renderer!: ReturnType<typeof TestRenderer.create>;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  renderers.push(renderer);
  return renderer;
};

const mountGate = (visible: boolean, navigation?: Emitter) => {
  const result = { current: false };
  const Probe = ({ show }: { show: boolean }) => {
    result.current = useModalPresentationGate(show, navigation);
    return null;
  };
  const renderer = mount(<Probe show={visible} />);
  return {
    result,
    setVisible: (show: boolean) =>
      act(() => renderer.update(<Probe show={show} />)),
  };
};

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  for (const renderer of renderers) act(() => renderer.unmount());
  renderers = [];
  jest.useRealTimers();
});

describe("useModalPresentationGate with a tracking screen", () => {
  it("does not present before a just-mounted screen reports the end of its push", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    const gate = mountGate(true);

    advance(MOUNT_WAIT_MS - 1);

    expect(gate.result.current).toBe(false);
  });

  it("presents once the screen reports transitionEnd", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    const gate = mountGate(true);
    advance(1);

    screen.emit("transitionEnd");

    expect(gate.result.current).toBe(true);
  });

  it("stops treating a mounted screen as transitioning when it never reports one", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    const gate = mountGate(true);

    advance(MOUNT_WAIT_MS);

    expect(gate.result.current).toBe(true);
  });

  it("presents straight away once the screen has settled", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    screen.emit("transitionEnd");
    const gate = mountGate(false);

    gate.setVisible(true);
    advance(1);

    expect(gate.result.current).toBe(true);
  });

  it("presents after a cancelled back gesture without waiting for the cap", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    screen.emit("transitionEnd");
    screen.emit("transitionStart");
    const gate = mountGate(true);
    advance(MOUNT_WAIT_MS);
    expect(gate.result.current).toBe(false);

    screen.emit("gestureCancel");

    expect(gate.result.current).toBe(true);
  });

  it("releases at the hard cap when a started transition never ends", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    screen.emit("transitionEnd");
    screen.emit("transitionStart");
    const gate = mountGate(true);

    advance(HARD_CAP_MS - 1);
    expect(gate.result.current).toBe(false);
    advance(1);

    expect(gate.result.current).toBe(true);
  });

  it("waits for transitionEnd when the push starts during the mount wait", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    const gate = mountGate(true);
    advance(1);
    screen.emit("transitionStart");

    advance(MOUNT_WAIT_MS);
    expect(gate.result.current).toBe(false);
    screen.emit("transitionEnd");

    expect(gate.result.current).toBe(true);
  });

  it("does not restart the mount wait for a modal that mounts after the screen settled", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    screen.emit("transitionEnd");

    const gate = mountGate(true, screen.navigation);
    advance(1);

    expect(gate.result.current).toBe(true);
  });

  it("never presents while hidden", () => {
    const screen = createScreen();
    mount(<TrackingScreen navigation={screen.navigation} />);
    const gate = mountGate(false);

    screen.emit("transitionEnd");
    advance(HARD_CAP_MS);

    expect(gate.result.current).toBe(false);
  });
});

describe("useModalPresentationGate without a tracking screen", () => {
  it("presents once pending interactions have run", () => {
    const gate = mountGate(true);

    advance(1);

    expect(gate.result.current).toBe(true);
  });
});

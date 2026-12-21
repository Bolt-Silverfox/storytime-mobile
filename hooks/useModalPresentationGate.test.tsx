import { NavigationContext } from "@react-navigation/native";
import type { ComponentProps } from "react";
import TestRenderer, { act } from "react-test-renderer";
import useModalPresentationGate from "./useModalPresentationGate";

type ScreenNavigation = ComponentProps<
  typeof NavigationContext.Provider
>["value"];

const MOUNT_WAIT_MS = 600;
const HARD_CAP_MS = 3000;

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
    navigation: navigation as unknown as ScreenNavigation,
    emit: (type: string) => {
      for (const callback of [...(listeners.get(type) ?? [])]) callback();
    },
    listenerCount: () =>
      [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
};

const mountGate = (visible: boolean, screen?: ScreenNavigation) => {
  const result = { current: false };
  const Probe = ({ show }: { show: boolean }) => {
    result.current = useModalPresentationGate(show);
    return null;
  };
  const tree = (show: boolean) =>
    screen ? (
      <NavigationContext.Provider value={screen}>
        <Probe show={show} />
      </NavigationContext.Provider>
    ) : (
      <Probe show={show} />
    );
  let renderer!: ReturnType<typeof TestRenderer.create>;
  act(() => {
    renderer = TestRenderer.create(tree(visible));
  });
  return {
    result,
    setVisible: (show: boolean) => act(() => renderer.update(tree(show))),
    unmount: () => act(() => renderer.unmount()),
  };
};

const flushImmediates = () =>
  act(() => {
    jest.advanceTimersByTime(1);
  });

describe("useModalPresentationGate", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("does not present while the hosting screen is still transitioning", () => {
    const screen = createScreen();
    const gate = mountGate(true, screen.navigation);

    flushImmediates();
    act(() => screen.emit("transitionStart"));
    act(() => {
      jest.advanceTimersByTime(HARD_CAP_MS - 2);
    });

    expect(gate.result.current).toBe(false);
  });

  it("presents once the hosting screen reports transitionEnd", () => {
    const screen = createScreen();
    const gate = mountGate(true, screen.navigation);
    act(() => screen.emit("transitionStart"));

    act(() => screen.emit("transitionEnd"));

    expect(gate.result.current).toBe(true);
  });

  it("presents immediately when the screen settled before the modal was requested", () => {
    const screen = createScreen();
    const gate = mountGate(false, screen.navigation);
    act(() => screen.emit("transitionEnd"));

    gate.setVisible(true);

    expect(gate.result.current).toBe(true);
  });

  it("releases after the mount wait when the screen reports no transition at all", () => {
    const screen = createScreen();
    const gate = mountGate(true, screen.navigation);

    act(() => {
      jest.advanceTimersByTime(MOUNT_WAIT_MS);
    });

    expect(gate.result.current).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("drops the recovery timeout once transitionEnd arrives", () => {
    const screen = createScreen();
    mountGate(true, screen.navigation);

    act(() => screen.emit("transitionEnd"));

    expect(jest.getTimerCount()).toBe(0);
  });

  it("presents after a cancelled back gesture without waiting for the timeout", () => {
    const screen = createScreen();
    const gate = mountGate(true, screen.navigation);
    act(() => screen.emit("transitionEnd"));
    act(() => screen.emit("transitionStart"));
    expect(gate.result.current).toBe(false);

    act(() => screen.emit("gestureCancel"));

    expect(gate.result.current).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("recovers once, at the hard cap, from a transition that never reports its end", () => {
    const screen = createScreen();
    const gate = mountGate(true, screen.navigation);
    act(() => screen.emit("transitionEnd"));
    act(() => screen.emit("transitionStart"));

    act(() => {
      jest.advanceTimersByTime(HARD_CAP_MS - 1);
    });
    expect(gate.result.current).toBe(false);
    act(() => {
      jest.advanceTimersByTime(1);
    });

    expect(gate.result.current).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("tracks each hosting screen separately", () => {
    const settledScreen = createScreen();
    const pushingScreen = createScreen();
    const settledGate = mountGate(false, settledScreen.navigation);
    const pushingGate = mountGate(false, pushingScreen.navigation);
    act(() => settledScreen.emit("transitionEnd"));

    settledGate.setVisible(true);
    pushingGate.setVisible(true);

    expect(settledGate.result.current).toBe(true);
    expect(pushingGate.result.current).toBe(false);
  });

  it("removes its listeners and timer on unmount", () => {
    const screen = createScreen();
    const gate = mountGate(true, screen.navigation);
    expect(screen.listenerCount()).toBeGreaterThan(0);

    gate.unmount();

    expect(screen.listenerCount()).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("never presents while hidden", () => {
    const screen = createScreen();
    const gate = mountGate(false, screen.navigation);

    act(() => screen.emit("transitionEnd"));

    expect(gate.result.current).toBe(false);
  });

  it("presents immediately outside any screen", () => {
    const gate = mountGate(true);

    expect(gate.result.current).toBe(true);
  });
});

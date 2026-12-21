import { NavigationContext } from "@react-navigation/native";
import { useContext, useEffect, useState } from "react";

const MOUNT_WAIT_MS = 600;

/**
 * Absolute ceiling. `transitionStart` without a matching `transitionEnd` (an
 * interrupted or cancelled gesture) would otherwise gate the modal forever,
 * and a modal that never opens is worse than one that opens a beat late.
 */
const HARD_CAP_MS = 3000;

type TransitionEmitter = {
  addListener: (
    type: "transitionStart" | "transitionEnd" | "gestureCancel",
    callback: () => void
  ) => () => void;
};

/**
 * Gates a React Native `<Modal>`'s `visible` prop until the screen hosting it
 * has finished transitioning.
 *
 * Presenting a Modal mid-transition produces a native window that renders
 * nothing but still swallows every touch, so the screen beneath looks normal
 * and is completely unresponsive, with no way to recover.
 *
 * @param visible whether the caller wants the modal shown
 * @returns whether it is safe to hand `visible` to the native Modal
 */
const useModalPresentationGate = (visible: boolean): boolean => {
  const screen = useContext(NavigationContext) as TransitionEmitter | undefined;
  const [transitioning, setTransitioning] = useState(screen !== undefined);

  useEffect(() => {
    if (!screen) {
      setTransitioning(false);
      return;
    }

    let recovery: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(recovery);
      recovery = undefined;
      setTransitioning(false);
    };
    const begin = (limitMs: number) => {
      clearTimeout(recovery);
      recovery = setTimeout(settle, limitMs);
      setTransitioning(true);
    };

    begin(MOUNT_WAIT_MS);
    const unsubscribers = [
      screen.addListener("transitionStart", () => begin(HARD_CAP_MS)),
      screen.addListener("transitionEnd", settle),
      screen.addListener("gestureCancel", settle),
    ];

    return () => {
      clearTimeout(recovery);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [screen]);

  return visible && !transitioning;
};

export default useModalPresentationGate;

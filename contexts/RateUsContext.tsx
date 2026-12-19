import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { NavigationContainerRefWithCurrent } from "@react-navigation/native";
import RateUsModal from "../components/modals/RateUsModal";
import { RootNavigatorParamList } from "../Navigation/RootNavigator";
import useDismissAppRating from "../hooks/tanstack/mutationHooks/useDismissAppRating";
import useMarkAppRated from "../hooks/tanstack/mutationHooks/useMarkAppRated";
import useGetUserProfile from "../hooks/tanstack/queryHooks/useGetUserProfile";
import { getFinishedStoryCount } from "../utils/rateUsStorage";
import { openStoreForRating } from "../utils/storeLinks";
import useAuth from "./AuthContext";

type RateUsContextType = {
  /**
   * Decides whether to show the rate-us prompt. When it shows, `onProceed` (if
   * given) is invoked after the modal closes. Returns true when the caller
   * should NOT run its own navigation: the prompt was shown, or the caller's
   * screen was left while eligibility was being checked.
   */
  maybePromptRateUs: (onProceed?: () => void) => Promise<boolean>;
  /** Opens the store to rate and marks the user as rated. */
  rateNow: () => void;
};

const RateUsContext = createContext<RateUsContextType | undefined>(undefined);

const RateUsProvider = ({
  children,
  navigationRef,
}: {
  children: ReactNode;
  navigationRef: NavigationContainerRefWithCurrent<RootNavigatorParamList>;
}) => {
  const { user } = useAuth();
  const { data: profile } = useGetUserProfile();
  const markAppRated = useMarkAppRated();
  const dismissAppRating = useDismissAppRating();

  const [visible, setVisible] = useState(false);
  const pendingProceedRef = useRef<(() => void) | null>(null);
  const pendingRouteKeyRef = useRef<string | undefined>(undefined);
  const promptOpenRef = useRef(false);
  const shownRef = useRef(false);
  const promptedThisSessionRef = useRef(false);
  // Reserved synchronously while an eligibility check is awaiting storage, so two
  // rapid calls can't both pass the guards and clobber pendingProceedRef.
  const checkInFlightRef = useRef(false);

  const currentRouteKey = useCallback(
    () =>
      navigationRef.isReady()
        ? navigationRef.getCurrentRoute()?.key
        : undefined,
    [navigationRef]
  );

  const ownsCurrentRoute = useCallback(
    () => pendingRouteKeyRef.current === currentRouteKey(),
    [currentRouteKey]
  );

  const runPending = useCallback(() => {
    const proceed = pendingProceedRef.current;
    pendingProceedRef.current = null;
    if (ownsCurrentRoute()) proceed?.();
  }, [ownsCurrentRoute]);

  const close = useCallback(() => {
    promptOpenRef.current = false;
    setVisible(false);
  }, []);

  const withdraw = useCallback(() => {
    pendingProceedRef.current = null;
    if (!shownRef.current) promptedThisSessionRef.current = false;
    close();
  }, [close]);

  useEffect(
    () => () => {
      pendingProceedRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (!visible) return;
    const closeIfLeft = () => {
      if (!ownsCurrentRoute()) withdraw();
    };
    const unsubscribe = navigationRef.addListener("state", closeIfLeft);
    closeIfLeft();
    return unsubscribe;
  }, [visible, navigationRef, ownsCurrentRoute, withdraw]);

  const rateNow = useCallback(() => {
    openStoreForRating();
    markAppRated.mutate(undefined, {
      onError: () => {
        // Persisting the rating failed — allow the prompt to reappear so the
        // decision can still be recorded rather than being silently lost.
        promptedThisSessionRef.current = false;
      },
    });
  }, [markAppRated]);

  const maybePromptRateUs = useCallback(
    async (onProceed?: () => void): Promise<boolean> => {
      const ownerRouteKey = currentRouteKey();
      if (promptOpenRef.current) {
        pendingProceedRef.current = onProceed ?? null;
        pendingRouteKeyRef.current = ownerRouteKey;
        return true;
      }
      // Never prompt guests/unauthed users or anyone already resolved.
      if (
        !profile ||
        profile.hasRatedApp ||
        profile.rateAppDismissedAt ||
        promptedThisSessionRef.current ||
        checkInFlightRef.current
      ) {
        return false;
      }

      // Reserve the check synchronously (before the awaited storage read) so a
      // concurrent call falls through to its own navigation instead of racing.
      checkInFlightRef.current = true;
      try {
        const finishedStoryCount = await getFinishedStoryCount(user?.id);
        if (ownerRouteKey !== currentRouteKey()) {
          return true;
        }
        if (finishedStoryCount < 1) {
          return false;
        }
        pendingProceedRef.current = onProceed ?? null;
        pendingRouteKeyRef.current = ownerRouteKey;
        promptedThisSessionRef.current = true;
        shownRef.current = false;
        promptOpenRef.current = true;
        setVisible(true);
        return true;
      } finally {
        checkInFlightRef.current = false;
      }
    },
    [profile, user?.id, currentRouteKey]
  );

  return (
    <RateUsContext.Provider value={{ maybePromptRateUs, rateNow }}>
      {children}
      <RateUsModal
        visible={visible}
        onShown={() => {
          shownRef.current = true;
        }}
        onRate={() => {
          if (!ownsCurrentRoute()) return withdraw();
          rateNow();
          close();
          runPending();
        }}
        onSendFeedback={() => {
          if (!ownsCurrentRoute()) return withdraw();
          dismissAppRating.mutate(undefined, {
            onError: () => {
              promptedThisSessionRef.current = false;
            },
          });
          // The user is heading to the feedback form, so drop any queued
          // post-prompt navigation (e.g. opening the next story) that would
          // otherwise override it.
          pendingProceedRef.current = null;
          close();
          if (navigationRef.isReady()) {
            navigationRef.navigate("protected", {
              screen: "parents",
              params: {
                screen: "profile",
                params: {
                  screen: "helpAndSupport",
                  params: { screen: "suggestions" },
                },
              },
            });
          }
        }}
        onDismiss={() => {
          if (!ownsCurrentRoute()) return withdraw();
          dismissAppRating.mutate(undefined, {
            onError: () => {
              // Dismissal didn't persist — let the prompt reappear so it isn't
              // silently treated as dismissed without the Profile card showing.
              promptedThisSessionRef.current = false;
            },
          });
          close();
          runPending();
        }}
        onCancel={() => {
          // Closed without choosing (scrim tap / hardware back). The prompt is
          // only ever shown once per account, so persisting this would burn it
          // on an accidental tap and the Profile card — which only appears once
          // `rateAppDismissedAt` is set — would never show either. Suppress for
          // this session only; the next launch can ask again.
          close();
          runPending();
        }}
      />
    </RateUsContext.Provider>
  );
};

const useRateUs = () => {
  const context = useContext(RateUsContext);
  if (!context) {
    throw new Error("RateUs context was used outside its scope");
  }
  return context;
};

export { RateUsProvider };
export default useRateUs;

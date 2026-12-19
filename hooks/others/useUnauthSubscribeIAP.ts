import { ErrorCode, useIAP } from "expo-iap";
import { useEffect, useState } from "react";
import { SUBSCRIPTION_IDS } from "../../constants";
import { SubscriptionPlan } from "../../types";
import { iapLogger } from "../../utils/logger";
import { getUserFacingError, UserFacingError } from "../../utils/errorMessages";

/**
 * IAP hook for unauthenticated users.
 * Handles purchase + finishTransaction without backend verification.
 * Backend verification is deferred to useSubscriptionSync on login/signup.
 */
const useUnauthSubscribeIAP = (
  selectedPlan: SubscriptionPlan,
  onPurchaseComplete?: () => void
) => {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isUserCancelled, setIsUserCancelled] = useState(false);

  const {
    connected,
    subscriptions,
    fetchProducts,
    requestPurchase,
    finishTransaction,
  } = useIAP({
    onPurchaseSuccess: async (purchase) => {
      try {
        await finishTransaction({ purchase });
        onPurchaseComplete?.();
      } catch (err) {
        iapLogger.error("Failed to finish transaction", err);
        setErrorMessage(getUserFacingError(err));
      }
    },
    onPurchaseError: (error) => {
      if (error.code === ErrorCode.UserCancelled) {
        setIsUserCancelled(true);
        setErrorMessage("No worries! You can subscribe anytime.");
      } else if (error.code === ErrorCode.IapNotAvailable) {
        // Expected store condition (no billing on device/emulator, restricted
        // account). warn-level = Sentry breadcrumb only, not an error issue.
        setIsUserCancelled(false);
        iapLogger.warn("IAP not available on this device", error);
        setErrorMessage("In-app purchases aren't available on this device.");
      } else {
        setIsUserCancelled(false);
        iapLogger.error("Subscription failed", error);
        setErrorMessage(error.message ?? "Unexpected error, try again");
      }
    },
  });

  useEffect(() => {
    if (!connected) {
      setIsLoading(true);

      const timeout = setTimeout(() => {
        setIsLoading(false);
        setErrorMessage("Could not connect to the store. Please try again.");
      }, 10_000);

      return () => clearTimeout(timeout);
    }

    // Clear any previous error when connected
    setErrorMessage("");

    const loadSubscriptions = async () => {
      try {
        setIsLoading(true);
        setErrorMessage("");
        await fetchProducts({ skus: [...SUBSCRIPTION_IDS], type: "subs" });
      } catch (err) {
        // Store product queries fail transiently (network/store-side) and the
        // user already sees the message; warn-level = breadcrumb, not a Sentry error.
        iapLogger.warn("Failed to fetch products", err);
        setErrorMessage(getUserFacingError(err));
      } finally {
        setIsLoading(false);
      }
    };

    (async () => {
      await loadSubscriptions();
    })();
  }, [connected, fetchProducts]);

  const getPlanName = (id: string): "Monthly" | "Yearly" => {
    return id === "1_month_subscription" ? "Monthly" : "Yearly";
  };

  const handlePurchase = async () => {
    try {
      setErrorMessage("");
      setIsUserCancelled(false);
      if (!selectedPlan) throw new UserFacingError("Select a valid plan");
      const sub = subscriptions.find((s) => {
        const id = s.id;
        return id ? getPlanName(id) === selectedPlan : false;
      });
      if (!sub) throw new UserFacingError("Subscription not found, retry.");
      const productId = sub.id;
      if (!productId) throw new UserFacingError("Product not found");
      await requestPurchase({
        request: {
          apple: { sku: productId },
          google: { skus: [productId] },
        },
        type: "subs",
      });
    } catch (err) {
      setErrorMessage(getUserFacingError(err));
    }
  };

  return {
    isLoading,
    errorMessage,
    isUserCancelled,
    subscriptions,
    handlePurchase,
    getPlanName,
  };
};

export default useUnauthSubscribeIAP;

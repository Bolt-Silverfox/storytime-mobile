import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import { useNavigation } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import useModalPresentationGate from "../../hooks/useModalPresentationGate";
import {
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ProtectedRoutesNavigationProp } from "../../Navigation/ProtectedNavigator";
import { GuestNavigatorProp } from "../../Navigation/GuestNavigator";
import useAuth from "../../contexts/AuthContext";
import useRestorePurchases from "../../hooks/others/useRestorePurchases";
import { QUERY_KEYS } from "../../constants";
import { subscriptionBenefits } from "../../data";
import useSubscribeIAP from "../../hooks/others/useSubscribeIAP";
import useParentalGate from "../../hooks/others/useParentalGate";
import { StoryQuota, SubscriptionPlan } from "../../types";
import SubscriptionOptions from "../SubscriptionOptions";
import ParentalGateModal from "./ParentalGateModal";
import { useTheme } from "../../theme/ThemeContext";
import type { Tokens } from "../../theme/tokens";

type PropTypes = {
  visible: boolean;
  storyId: string;
  quota?: StoryQuota;
  mode?: "blocking" | "reminder";
  onClose?: () => void;
};

const StoryLimitModal = ({
  visible,
  storyId,
  quota,
  mode = "blocking",
  onClose,
}: PropTypes) => {
  const { tokens } = useTheme();
  const modalStyles = useMemo(() => makeModalStyles(tokens), [tokens]);
  const navigator = useNavigation<
    ProtectedRoutesNavigationProp | GuestNavigatorProp
  >();
  const queryClient = useQueryClient();
  const { isGuest } = useAuth();
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>(null);

  const isDismissible = mode === "reminder";

  const canPresent = useModalPresentationGate(visible, navigator);

  const handleCancel = () => {
    if (isDismissible && onClose) {
      onClose();
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (navigator as any).reset({
        index: 0,
        routes: [{ name: isGuest ? "guestTabs" : "parents" }],
      });
    }
  };

  const handleSubscribed = () => {
    queryClient.invalidateQueries({ queryKey: ["story", storyId] });
    queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.GET_STORY_QUOTA] });
    if (onClose) {
      onClose();
    } else {
      // Blocking mode without onClose: navigate away after successful subscription
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (navigator as any).reset({
        index: 0,
        routes: [{ name: isGuest ? "guestTabs" : "parents" }],
      });
    }
  };

  const {
    isLoading,
    errorMessage,
    isUserCancelled,
    subscriptions,
    handlePurchase,
    getPlanName,
  } = useSubscribeIAP(selectedPlan, handleSubscribed);
  const gate = useParentalGate();

  const {
    handleRestore,
    isRestoring,
    error: restoreError,
  } = useRestorePurchases();

  const used = quota?.used ?? 0;
  const totalAllowed = quota?.totalAllowed ?? 0;

  const title = quota
    ? `${used}/${totalAllowed} Free Stories Read`
    : "Free Stories Read";

  const subtitle = !isDismissible
    ? `That was the last of your ${totalAllowed} free stories. With the Freemium plan, you'll receive 1 free story every week. Upgrade now for full access to our entire story library.`
    : `As a freemium user, you are entitled to ${totalAllowed} free stories overall and 1 free story weekly.`;

  const navigateToTerms = () => {
    onClose?.();
    if (isGuest) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (navigator as any).navigate("termsOfService");
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (navigator as any).navigate("parents", {
        screen: "profile",
        params: {
          screen: "helpAndSupport",
          params: { screen: "termsAndConditions" },
        },
      });
    }
  };

  const navigateToPrivacy = () => {
    onClose?.();
    if (isGuest) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (navigator as any).navigate("privacyScreen");
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (navigator as any).navigate("parents", {
        screen: "profile",
        params: {
          screen: "helpAndSupport",
          params: { screen: "privacyAndPolicy" },
        },
      });
    }
  };

  return (
    <Modal
      visible={visible && canPresent}
      transparent
      animationType="slide"
      onRequestClose={handleCancel}
    >
      <View style={modalStyles.overlay}>
        <Pressable
          onPress={isDismissible ? handleCancel : undefined}
          style={StyleSheet.absoluteFill}
          accessibilityRole={isDismissible ? "button" : undefined}
          accessibilityLabel={isDismissible ? "Close" : undefined}
        />
        <View style={modalStyles.sheet}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={modalStyles.scrollContent}
          >
            {/* Icon */}
            <View style={modalStyles.iconCircle}>
              <FontAwesome5 name="book-reader" size={44} color="#F4845F" />
            </View>

            {/* Title */}
            <Text style={modalStyles.title}>{title}</Text>

            {/* Subtitle */}
            <Text style={modalStyles.subtitle}>{subtitle}</Text>

            {/* Divider */}
            <View style={modalStyles.divider} />

            {/* Benefits section */}
            <View style={modalStyles.fullWidthGap16}>
              <Text style={modalStyles.benefitsTitle}>
                What you'll enjoy as a premium user
              </Text>
              <View style={modalStyles.gap12}>
                {subscriptionBenefits.map((benefit) => (
                  <View key={benefit} style={modalStyles.benefitRow}>
                    <Image
                      source={require("../../assets/icons/tick.png")}
                      style={[
                        modalStyles.tickIcon,
                        { tintColor: tokens.blueAccent },
                      ]}
                    />
                    <Text style={modalStyles.benefitText}>{benefit}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Summary text */}
            <Text style={modalStyles.summaryText}>
              You won't just listen, you'll have an unlimited learning
              experience, with the voice type you choose.
            </Text>

            {/* Divider */}
            <View style={modalStyles.divider} />

            {/* Plan selection */}
            {errorMessage ? (
              <Text
                style={[
                  modalStyles.errorText,

                  {
                    color: isUserCancelled ? tokens.textBody : tokens.errorText,
                  },
                ]}
              >
                {errorMessage}
              </Text>
            ) : null}

            <SubscriptionOptions
              isLoading={isLoading}
              getPlanName={getPlanName}
              selectedPlan={selectedPlan}
              setSelectedPlan={setSelectedPlan}
              subscriptions={subscriptions}
            />

            {/* Divider */}
            <View style={modalStyles.divider} />

            {/* Auto-renewal disclosure */}
            <View style={modalStyles.disclosureBox}>
              <Text style={modalStyles.disclosureText}>
                {Platform.OS === "ios"
                  ? "Subscription automatically renews unless canceled at least 24 hours before the end of the current period. Payment will be charged to your Apple ID account at confirmation of purchase. You can manage and cancel your subscriptions by going to your Account Settings on the App Store after purchase."
                  : "Subscription automatically renews unless canceled at least 24 hours before the end of the current period. Payment will be charged to your Google Play account at confirmation of purchase. You can manage and cancel your subscriptions in Google Play Store subscription settings."}
              </Text>
            </View>

            {/* Buttons */}
            <View style={modalStyles.fullWidthGap12}>
              <Pressable
                onPress={() => gate.guard(handlePurchase)}
                disabled={!selectedPlan || isLoading}
                style={[
                  modalStyles.subscribeButton,
                  // eslint-disable-next-line react-native/no-inline-styles
                  {
                    backgroundColor:
                      selectedPlan && !isLoading ? "#FF6B35" : "#FFB8AD",
                    opacity: selectedPlan && !isLoading ? 1 : 0.6,
                  },
                ]}
              >
                <Text style={modalStyles.subscribeButtonText}>
                  Subscribe to Premium
                </Text>
              </Pressable>
              <ParentalGateModal
                visible={gate.visible}
                onPass={gate.onPass}
                onCancel={gate.onCancel}
              />

              <View style={modalStyles.legalLinks}>
                <Pressable onPress={navigateToTerms}>
                  <Text style={modalStyles.legalLinkText}>
                    Terms of Service
                  </Text>
                </Pressable>
                <Pressable onPress={navigateToPrivacy}>
                  <Text style={modalStyles.legalLinkText}>Privacy Policy</Text>
                </Pressable>
              </View>

              <Pressable
                onPress={handleRestore}
                disabled={isRestoring}
                style={modalStyles.restoreButton}
              >
                <Text style={modalStyles.restoreLinkText}>
                  {isRestoring ? "Restoring..." : "Restore Purchases"}
                </Text>
              </Pressable>
              {restoreError ? (
                <Text style={modalStyles.disclosureText}>{restoreError}</Text>
              ) : null}

              <Pressable
                onPress={handleCancel}
                style={modalStyles.cancelButton}
              >
                <Text style={modalStyles.cancelButtonText}>Cancel</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const makeModalStyles = (tokens: Tokens) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: "rgba(33, 33, 33, 0.6)",
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: tokens.surface,
      borderTopLeftRadius: 32,
      borderTopRightRadius: 32,
      paddingHorizontal: 16,
      paddingTop: 32,
      paddingBottom: 32,
      maxHeight: "90%",
    },
    scrollContent: {
      alignItems: "center",
      gap: 20,
    },
    iconCircle: {
      width: 100,
      height: 100,
      borderRadius: 50,
      borderWidth: 2.5,
      borderColor: "#F96B3C",
      backgroundColor: tokens.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      fontFamily: "quilka",
      fontSize: 24,
      fontWeight: "700",
      color: tokens.textStrong,
      textAlign: "center",
    },
    subtitle: {
      fontFamily: "abeezee",
      fontSize: 14,
      color: tokens.textBody,
      textAlign: "center",
      paddingHorizontal: 8,
    },
    divider: {
      height: 0.5,
      backgroundColor: tokens.borderLight,
      width: "100%",
    },
    fullWidthGap16: {
      width: "100%",
      gap: 16,
    },
    benefitsTitle: {
      fontFamily: "quilka",
      fontSize: 18,
      fontWeight: "700",
      color: tokens.textStrong,
    },
    gap12: {
      gap: 12,
    },
    benefitRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    tickIcon: {
      width: 17,
      height: 14,
    },
    benefitText: {
      fontFamily: "abeezee",
      fontSize: 16,
      color: tokens.textStrong,
      flex: 1,
    },
    summaryText: {
      fontFamily: "abeezee",
      fontSize: 16,
      color: tokens.textStrong,
    },
    errorText: {
      fontFamily: "abeezee",
      fontSize: 14,
      textAlign: "center",
    },
    fullWidthGap12: {
      width: "100%",
      gap: 12,
    },
    subscribeButton: {
      borderRadius: 99,
      height: 46,
      alignItems: "center",
      justifyContent: "center",
    },
    subscribeButtonText: {
      fontFamily: "abeezee",
      fontSize: 16,
      color: "white",
      fontWeight: "600",
    },
    cancelButton: {
      borderWidth: 0.5,
      borderColor: tokens.textStrong,
      borderRadius: 99,
      height: 46,
      alignItems: "center",
      justifyContent: "center",
    },
    cancelButtonText: {
      fontFamily: "abeezee",
      fontSize: 16,
      color: tokens.textStrong,
    },
    disclosureBox: {
      width: "100%",
      backgroundColor: "#FFF9C4",
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    disclosureText: {
      fontFamily: "abeezee",
      fontSize: 10,
      lineHeight: 16,
      color: "#616161",
    },
    legalLinks: {
      flexDirection: "row",
      justifyContent: "center",
      gap: 16,
    },
    legalLinkText: {
      fontFamily: "abeezee",
      fontSize: 12,
      color: tokens.purple,
      textDecorationLine: "underline",
    },
    restoreButton: {
      alignItems: "center",
      paddingVertical: 8,
    },
    restoreLinkText: {
      fontFamily: "abeezee",
      fontSize: 14,
      color: tokens.purple,
    },
  });

export default StoryLimitModal;

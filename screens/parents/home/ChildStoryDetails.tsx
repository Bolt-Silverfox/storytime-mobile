import Entypo from "@expo/vector-icons/Entypo";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { useState } from "react";
import {
  ImageBackground,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import Icon from "../../../components/Icon";
import AboutStoryModesModal from "../../../components/modals/AboutStoryModesModal";
import ShareStoryModal from "../../../components/modals/ShareStoryModal";
import SubscriptionModal from "../../../components/modals/SubscriptionModal";
import StoryDetailsCTA from "../../../components/StoryDetailsCTA";
import CustomButton from "../../../components/UI/CustomButton";
import SafeAreaWrapper from "../../../components/UI/SafeAreaWrapper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import useGetGuestStoryAccess from "../../../hooks/tanstack/queryHooks/useGetGuestStoryAccess";
import useGetStoryProgress from "../../../hooks/tanstack/queryHooks/useGetStoryProgress";
import useGetStoryQuota from "../../../hooks/tanstack/queryHooks/useGetStoryQuota";
import useIsPremium from "../../../hooks/useIsPremium";
import useAuth from "../../../contexts/AuthContext";
import useRateUs from "../../../contexts/RateUsContext";
import GuestQuotaBanner from "../../../components/GuestQuotaBanner";
import {
  StoryNavigatorParamList,
  StoryNavigatorProp,
} from "../../../Navigation/StoryNavigator";
import { StoryModes } from "../../../types";
import { secondsToMinutes } from "../../../utils/utils";

type RoutePropTypes = RouteProp<StoryNavigatorParamList, "childStoryDetails">;

const ChildStoryDetails = () => {
  const navigator = useNavigation<StoryNavigatorProp>();
  const { params } = useRoute<RoutePropTypes>();
  const {
    ageMax,
    ageMin,
    durationSeconds,
    categories,
    title,
    description,
    coverImageUrl,
    id,
    createdAt,
    isInteractive,
    questions,
  } = params.story;
  const [selectedMode, setSelectedMode] = useState<StoryModes>("plain");
  const hasQuiz = isInteractive && questions && questions.length > 0;
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const { isPremium } = useIsPremium();
  const { isGuest } = useAuth();
  const { maybePromptRateUs } = useRateUs();
  const { data: quota, isFetching: isQuotaFetching } = useGetStoryQuota();
  const { data: guestStoryAccess, isPending: isGuestAccessPending } =
    useGetGuestStoryAccess(id);
  const { data: storyProgress, isFetching: isProgressFetching } =
    useGetStoryProgress(id);
  const hasExistingProgress = isGuest
    ? (guestStoryAccess?.alreadyRead ?? false)
    : !!storyProgress;
  const isGuestAccessCheckLoading = isGuest && isGuestAccessPending;
  const hasReachedLimit = isGuest
    ? !!guestStoryAccess && !isGuestAccessPending && !guestStoryAccess.canAccess
    : !isPremium &&
      !hasExistingProgress &&
      !isQuotaFetching &&
      !isProgressFetching &&
      (quota?.remaining ?? 0) === 0;

  const duration = secondsToMinutes(durationSeconds);
  const handleShare = () => setIsShareModalOpen(true);
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaWrapper variant="transparent">
      <View className="relative flex flex-1 bg-background-soft pb-5">
        <ScrollView contentContainerClassName="pb-10 bg-background-soft flex-col">
          <ImageBackground
            source={{ uri: coverImageUrl }}
            resizeMode="cover"
            className="relative flex h-[50vh] max-h-[500px] flex-col justify-end px-4 pb-8"
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() => navigator.goBack()}
              hitSlop={8}
              // The cover image is deliberately full-bleed (the wrapper omits
              // the top safe-area edge), so this button must offset itself by
              // the inset. A fixed `top-10` put most of its 40pt target under
              // the status bar, leaving only a ~10pt strip that responded.
              style={{ top: insets.top + 8 }}
              className="absolute left-4 flex size-10 items-center justify-center rounded-full bg-primary"
            >
              <Entypo name="chevron-thin-left" size={24} color="white" />
            </Pressable>
            <View className="flex flex-row justify-around gap-3 rounded-2xl bg-purple p-5">
              <View className="flex flex-col gap-y-2">
                <Text className="text-center font-[quilka] text-sm text-white">
                  Age range
                </Text>
                <Text className="text-center font-[abeezee] text-xs text-purple-light">
                  {ageMin} - {ageMax} Years
                </Text>
              </View>
              <View className="flex flex-col gap-y-2">
                <Text className="text-center font-[quilka] text-sm text-white">
                  Duration
                </Text>
                <Text className="text-center font-[abeezee] text-xs text-purple-light">
                  {duration > 0 ? duration : "<1"}
                  {duration > 1 ? " mins" : " min"}
                </Text>
              </View>
              <View className="flex flex-col gap-y-2">
                <Text className="text-center font-[quilka] text-sm text-white">
                  Category
                </Text>
                <Text className="text-center font-[abeezee] text-xs capitalize text-purple-light">
                  {categories?.[0]?.name ?? "Uncategorized"}
                </Text>
              </View>
            </View>
          </ImageBackground>
          <View className="-mt-4 flex flex-col rounded-t-3xl bg-surface px-4 py-6">
            <View className="flex flex-col gap-y-3 border-b border-b-line-light pb-6">
              <Text
                accessibilityLabel="story title"
                className="font-[quilka] text-3xl text-fg"
              >
                {title}{" "}
              </Text>
              <Text
                accessibilityLabel="story description"
                className="font-[abeezee] text-base text-body"
              >
                {description}
              </Text>
            </View>
            <View className="flex flex-col gap-y-6 border-b border-line-light py-6">
              <View className="flex flex-row items-center justify-between">
                <Text className="font-[abeezee] text-sm text-fg">
                  Select preferred story mode
                </Text>
                <Pressable
                  onPress={() => setShowAboutModal(true)}
                  accessibilityRole="button"
                  accessibilityLabel="About story modes"
                  hitSlop={12}
                >
                  <Icon name="CircleQuestionMark" size={18} />
                </Pressable>
              </View>
              <View className="flex flex-row gap-x-2">
                <Pressable
                  onPress={() => setSelectedMode("plain")}
                  accessibilityRole="button"
                  accessibilityLabel="Select plain story mode"
                  accessibilityState={{ selected: selectedMode === "plain" }}
                  className={`flex-1 rounded-lg border p-3 ${
                    selectedMode === "plain"
                      ? "border-primary/20 bg-primary"
                      : "border-line-light bg-surface/60"
                  }`}
                >
                  <Text
                    className={`font-[quilka] text-sm ${
                      selectedMode === "plain" ? "text-white" : "text-fg"
                    }`}
                  >
                    Plain story mode
                  </Text>
                  <Text
                    className={`text-wrap font-[abeezee] text-sm ${
                      selectedMode === "plain" ? "text-[#FED0C1]" : "text-body"
                    }`}
                  >
                    Enjoy storytelling without stress.
                  </Text>
                </Pressable>
                {hasQuiz && (
                  <Pressable
                    onPress={() => setSelectedMode("interactive")}
                    accessibilityRole="button"
                    accessibilityLabel="Select interactive story mode"
                    accessibilityState={{
                      selected: selectedMode === "interactive",
                    }}
                    className={`flex-1 rounded-lg border p-3 ${
                      selectedMode === "interactive"
                        ? "border-primary/20 bg-primary"
                        : "border-line-light bg-surface/60"
                    }`}
                  >
                    <Text
                      className={`font-[quilka] text-sm ${
                        selectedMode === "interactive"
                          ? "text-white"
                          : "text-fg"
                      }`}
                    >
                      Interactive story mode
                    </Text>
                    <Text
                      className={`text-wrap font-[abeezee] text-sm ${
                        selectedMode === "interactive"
                          ? "text-[#FED0C1]"
                          : "text-body"
                      }`}
                    >
                      Listen, enjoy and answer questions to the stories.
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          </View>
          <StoryDetailsCTA
            onShare={handleShare}
            story={{
              ageRange: `${ageMin}-${ageMax}`,
              id,
              title,
              description,
              coverImageUrl,
              createdAt,
              durationSeconds,
              categories,
              storyId: id,
            }}
          />
        </ScrollView>
        <View className="border-t border-t-line-light bg-background-soft px-4">
          {isGuest && guestStoryAccess && !hasReachedLimit && (
            <GuestQuotaBanner remaining={guestStoryAccess.remaining} />
          )}
          {!isGuest && !isPremium && quota && !hasReachedLimit && (
            <Text className="py-2 text-center font-[abeezee] text-xs text-body">
              {quota.remaining} {quota.remaining === 1 ? "story" : "stories"}{" "}
              remaining
            </Text>
          )}
          {hasReachedLimit ? (
            isGuest ? (
              <CustomButton
                onPress={() =>
                  navigator.getParent()?.navigate("signUp" as never)
                }
                text="Sign Up to Read More"
                ariaLabel="Sign up to read more stories"
              />
            ) : (
              <CustomButton
                onPress={() => setIsSubscriptionModalOpen(true)}
                text="Subscribe to Read"
                ariaLabel="Subscribe to read more stories"
              />
            )
          ) : (
            <CustomButton
              disabled={isGuestAccessCheckLoading}
              onPress={async () => {
                if (isGuestAccessCheckLoading) return;
                const goToStory = () =>
                  navigator.navigate("readStory", {
                    storyId: id,
                    mode: selectedMode,
                    page: params.page,
                  });
                const shown = await maybePromptRateUs(goToStory);
                if (!shown) goToStory();
              }}
              text="Start Reading"
              ariaLabel="Start reading this story"
            />
          )}
        </View>
        <AboutStoryModesModal
          isOpen={showAboutModal}
          onClose={() => setShowAboutModal(false)}
        />
        <SubscriptionModal
          isOpen={isSubscriptionModalOpen}
          onClose={() => setIsSubscriptionModalOpen(false)}
        />
        <ShareStoryModal
          isOpen={isShareModalOpen}
          onClose={() => setIsShareModalOpen(false)}
          storyId={id}
          storyTitle={title}
        />
      </View>
    </SafeAreaWrapper>
  );
};

export default ChildStoryDetails;

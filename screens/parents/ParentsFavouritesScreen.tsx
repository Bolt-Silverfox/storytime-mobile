import { FlashList } from "@shopify/flash-list";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import CustomEmptyState from "../../components/emptyState/CustomEmptyState";
import ErrorComponent from "../../components/ErrorComponent";
import { getUserFacingError } from "../../utils/errorMessages";
import FavouriteStoryItem from "../../components/FavouriteStoryItem";
import Icon from "../../components/Icon";
import LoadingOverlay from "../../components/LoadingOverlay";
import FavouriteStoriesModal from "../../components/modals/FavouriteStoryModal";
import SafeAreaWrapper from "../../components/UI/SafeAreaWrapper";
import useQueryParentsFavourites from "../../hooks/tanstack/queryHooks/queryParentFavourites";
import useRefreshControl from "../../hooks/others/useRefreshControl";
import { AgeGroupType, FavouriteStory } from "../../types";
import { useTheme } from "../../theme/ThemeContext";

const favouriteKeyExtractor = (item: FavouriteStory) => item.id;

type AgeFilter = AgeGroupType | "ALL";
type AgeRangeFilter =
  | { key: "ALL"; label: string }
  | { key: AgeGroupType; label: string; min: number; max: number };

const AGE_FILTERS: readonly AgeRangeFilter[] = [
  { key: "ALL", label: "All" },
  { key: "1-3", label: "1 – 3 years", min: 1, max: 3 },
  { key: "4-6", label: "4 – 6 years", min: 4, max: 6 },
  { key: "7-9", label: "7 – 9 years", min: 7, max: 9 },
  // "10-12" temporarily removed — no stories for that age yet (see types.ts ageGroups)
] as const;

const ParentsFavouritesScreen = () => {
  const { tokens } = useTheme();
  const {
    data,
    isPending,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useQueryParentsFavourites();
  const { refreshing, onRefresh } = useRefreshControl(refetch);

  const [activeItem, setActiveItem] = useState<FavouriteStory | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilterOption, setActiveFilterOption] = useState<
    "search" | "age" | null
  >(null);
  const [selectedAge, setSelectedAge] = useState<AgeFilter>("ALL");

  const favourites = useMemo(() => {
    const all = data?.pages.flatMap((page) => page.data) ?? [];
    const seen = new Set<string>();
    return all.filter((s) => {
      if (!s?.id) return false;
      if (seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
  }, [data]);

  const filteredStories = useMemo(() => {
    return favourites.filter((story) => {
      const q = searchQuery.trim().toLowerCase();

      if (q.length > 0) {
        return story.title.toLowerCase().includes(q);
      }

      if (selectedAge === "ALL") return true;

      const filter = AGE_FILTERS.find(
        (f): f is Extract<AgeRangeFilter, { min: number }> =>
          f.key === selectedAge && "min" in f && "max" in f
      );

      if (!filter) return true;

      const [sMin, sMax] = story.ageRange.split("-").map(Number);
      return sMin <= filter.max && sMax >= filter.min;
    });
  }, [favourites, searchQuery, selectedAge]);

  const handleEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const renderItem = useCallback(
    ({ item: story }: { item: FavouriteStory }) => (
      <FavouriteStoryItem story={story} setActiveStory={setActiveItem} />
    ),
    []
  );

  if (error)
    return (
      <ErrorComponent message={getUserFacingError(error)} refetch={refetch} />
    );
  if (isPending) return <LoadingOverlay visible />;

  const showNoData = favourites.length === 0;
  const showNoMatches = favourites.length > 0 && filteredStories.length === 0;

  const resetFilters = () => {
    setSelectedAge("ALL");
    setSearchQuery("");
  };

  return (
    <SafeAreaWrapper variant="solid">
      <View className="flex-1 bg-background-soft">
        <View className="flex flex-row items-center justify-between border-b border-b-line-soft bg-surface px-4 pb-5 pt-2">
          <Text className="flex-1 font-[abeezee] text-xl text-fg">
            Favourites
          </Text>
          <View className="flex flex-row items-center gap-x-5">
            <Icon
              name={activeFilterOption === "age" ? "X" : "Funnel"}
              onPress={() => {
                setActiveFilterOption((a) => (a === "age" ? null : "age"));
                resetFilters();
              }}
              color={
                activeFilterOption === "age" ? tokens.danger : tokens.textStrong
              }
            />
            <Icon
              name={activeFilterOption === "search" ? "X" : "Search"}
              onPress={() => {
                setActiveFilterOption((a) =>
                  a === "search" ? null : "search"
                );
                resetFilters();
              }}
              color={
                activeFilterOption === "search"
                  ? tokens.danger
                  : tokens.textStrong
              }
            />
          </View>
        </View>
        {activeFilterOption === "age" && (
          <View className="py-3">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="flex-row gap-x-2 px-4"
            >
              {AGE_FILTERS.map((age) => {
                const active = age.key === selectedAge;

                return (
                  <Pressable
                    key={age.key}
                    onPress={() => setSelectedAge(age.key)}
                    className={`h-10 items-center justify-center rounded-full px-6 ${
                      active ? "bg-blue" : "border border-line bg-surface"
                    }`}
                  >
                    <Text
                      className={`font-[abeezee] text-base ${
                        active ? "text-white" : "text-body"
                      }`}
                    >
                      {age.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}
        {activeFilterOption === "search" && (
          <View className="px-4 py-3">
            <View className="flex-row items-center rounded-full border px-4 py-1">
              <Icon name="Search" />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search favourites..."
                placeholderTextColor={tokens.textMuted}
                className="flex-1 font-[abeezee] text-base text-fg"
                returnKeyType="search"
              />

              {searchQuery.length > 0 && (
                <Pressable onPress={() => setSearchQuery("")}>
                  <Text className="px-2 text-lg text-fg">✕</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}

        <FlashList
          data={showNoData || showNoMatches ? [] : filteredStories}
          keyExtractor={favouriteKeyExtractor}
          renderItem={renderItem}
          drawDistance={500}
          contentContainerStyle={styles.contentContainer}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.5}
          ItemSeparatorComponent={FavouritesSeparator}
          ListFooterComponent={
            isFetchingNextPage ? (
              <View style={styles.footer}>
                <ActivityIndicator size="small" color={tokens.textStrong} />
                <Text className="mt-2 font-[abeezee] text-sm text-body">
                  Loading more favourites...
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            showNoData ? (
              <CustomEmptyState
                url={require("../../assets/images/favourites-empty-state.png")}
                message="No Favourites added yet"
                secondaryMessage="You do not have any favourite stories added yet"
              />
            ) : showNoMatches ? (
              <CustomEmptyState
                url={require("../../assets/images/favourites-empty-state.png")}
                message="No matching favourites"
                secondaryMessage="Try changing filters or search"
              />
            ) : null
          }
        />
        {activeItem && (
          <FavouriteStoriesModal
            isOpen={activeItem !== null}
            onClose={() => setActiveItem(null)}
            story={activeItem}
          />
        )}
      </View>
    </SafeAreaWrapper>
  );
};

const styles = StyleSheet.create({
  contentContainer: {
    paddingHorizontal: 16,
    paddingBottom: 40,
    paddingTop: 24,
  },
  footer: { height: 60, alignItems: "center", justifyContent: "center" },
  separator: { height: 16 },
});
const FavouritesSeparator = () => <View style={styles.separator} />;

export default ParentsFavouritesScreen;

import { FlashList } from "@shopify/flash-list";
import { Dispatch, SetStateAction, useCallback, useMemo } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import useGetLibraryStories from "../hooks/tanstack/queryHooks/useGetLibraryStories";
import useRefreshControl from "../hooks/others/useRefreshControl";
import { LibraryFilterType } from "../types";
import ErrorComponent from "./ErrorComponent";
import { getUserFacingError } from "../utils/errorMessages";
import LibraryStoryItem from "./LibraryStoryItem";
import LoadingIcon from "./LoadingIcon";
import CustomEmptyState from "./emptyState/CustomEmptyState";

const storyKeyExtractor = (item: { id: string }) => item.id;

type PropTypes = {
  storyFilter: LibraryFilterType;
  setActiveStory: Dispatch<
    SetStateAction<{
      title: string;
      id: string;
    } | null>
  >;
};

const LoadingComponent = ({ storyFilter }: { storyFilter: string }) => {
  return (
    <View className="flex flex-1 flex-col items-center justify-center gap-y-4">
      <LoadingIcon />
      <Text className="text-center font-[abeezee] text-xl text-fg">
        Loading {storyFilter} stories
      </Text>
    </View>
  );
};

const LibraryStories = ({ storyFilter, setActiveStory }: PropTypes) => {
  const {
    data,
    isPending,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useGetLibraryStories(storyFilter);
  const { refreshing, onRefresh } = useRefreshControl(refetch);

  const stories = useMemo(() => {
    const all = data?.pages.flatMap((page) => page.data) ?? [];
    const seen = new Set<string>();
    return all.filter((s) => {
      if (!s?.id) return false;
      if (seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
  }, [data]);

  const renderStoryItem = useCallback(
    ({ item: story }: { item: (typeof stories)[number] }) => (
      <LibraryStoryItem story={story} setActiveStory={setActiveStory} />
    ),
    [setActiveStory]
  );

  const handleEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (isPending) return <LoadingComponent storyFilter={storyFilter} />;
  if (error)
    return (
      <ErrorComponent message={getUserFacingError(error)} refetch={refetch} />
    );

  return (
    <FlashList
      data={stories}
      keyExtractor={storyKeyExtractor}
      drawDistance={500}
      contentContainerStyle={styles.contentContainer}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
      renderItem={renderStoryItem}
      onEndReached={handleEndReached}
      onEndReachedThreshold={0.5}
      ItemSeparatorComponent={VerticalSeparator}
      ListFooterComponent={
        isFetchingNextPage ? (
          <View style={styles.footer}>
            <ActivityIndicator size="small" />
            <Text className="mt-2 font-[abeezee] text-sm text-body">
              Loading more stories...
            </Text>
          </View>
        ) : null
      }
      ListEmptyComponent={
        <CustomEmptyState
          url={require("../assets/images/stories-empty-state.png")}
          message={`No ${storyFilter} stories`}
          secondaryMessage={`You do not have any ${storyFilter} stories yet`}
        />
      }
    />
  );
};

const styles = StyleSheet.create({
  contentContainer: { paddingHorizontal: 16, paddingBottom: 20 },
  footer: { height: 60, alignItems: "center", justifyContent: "center" },
  separator: { height: 24 },
});
const VerticalSeparator = () => <View style={styles.separator} />;

export default LibraryStories;

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import type { UseStoryAudioBatchSSEResult } from "../../useStoryAudioBatchSSE";
import useBatchStoryAudio from "./useBatchStoryAudio";

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  multiRemove: jest.fn(),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock("../../../apiFetch", () => {
  const actual = jest.requireActual("../../../apiFetch");
  return { __esModule: true, ...actual, default: jest.fn() };
});
jest.mock("../../../components/Icon", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../utils/logger", () => ({
  audioLogger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

let mockSse: UseStoryAudioBatchSSEResult;
jest.mock("../../useStoryAudioBatchSSE", () => ({
  __esModule: true,
  default: () => mockSse,
}));

const STORY = "story-1";

const paragraphs = (audio: (string | null)[]) =>
  audio.map((audioUrl, index) => ({ index, text: `p${index}`, audioUrl }));

const seedCache = (client: QueryClient, voiceId: string, jobId: string) =>
  client.setQueryData(["batchStoryAudio", STORY, voiceId], {
    success: true,
    data: {
      paragraphs: paragraphs([null, null]),
      totalParagraphs: 2,
      wasTruncated: false,
      voiceId,
      batchJobId: jobId,
      pendingParagraphs: 2,
    },
  });

const sseFor = (
  jobId: string,
  status: UseStoryAudioBatchSSEResult["status"]
): UseStoryAudioBatchSSEResult => ({
  completedParagraphs: [],
  status,
  totalParagraphs: status === "completed" ? 2 : undefined,
  failedCount: status === "completed" ? 2 : undefined,
  sseFailed: false,
  jobId,
});

let latest: ReturnType<typeof useBatchStoryAudio>;
const Probe = ({ voiceId }: { voiceId: string }) => {
  latest = useBatchStoryAudio(STORY, voiceId);
  return <Text>{String(latest.isStillGenerating)}</Text>;
};

let client: QueryClient;
let renderer: ReturnType<typeof TestRenderer.create> | undefined;

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  client.clear();
});

it("keeps the new voice's batch when the old batch's terminal status lands in the same commit", async () => {
  client = new QueryClient();
  seedCache(client, "voice-a", "job-a");
  seedCache(client, "voice-b", "job-b");
  mockSse = sseFor("job-a", "processing");

  await act(async () => {
    renderer = TestRenderer.create(
      <QueryClientProvider client={client}>
        <Probe voiceId="voice-a" />
      </QueryClientProvider>
    );
  });
  expect(latest.isStillGenerating).toBe(true);

  mockSse = sseFor("job-a", "completed");
  await act(async () => {
    renderer!.update(
      <QueryClientProvider client={client}>
        <Probe voiceId="voice-b" />
      </QueryClientProvider>
    );
  });

  expect(latest.isStillGenerating).toBe(true);
  expect(latest.failedParagraphs).toEqual([]);
});

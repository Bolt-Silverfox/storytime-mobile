import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TestRenderer, { act } from "react-test-renderer";
import apiFetch from "../../../apiFetch";
import useBatchStoryAudio, {
  BatchParagraph,
  BatchStoryAudioResponse,
} from "./useBatchStoryAudio";

jest.mock("../../../apiFetch", () => ({
  __esModule: true,
  default: jest.fn(),
  ApiError: class ApiError extends Error {
    status = 0;
  },
}));

jest.mock("../../../constants", () => ({
  BASE_URL: "https://api.test",
}));

jest.mock("../../../utils/utils", () => ({
  getErrorMessage: (err: unknown) => String(err),
}));

jest.mock("../../../utils/logger", () => ({
  audioLogger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const mockSseIdle = {
  status: "connecting" as const,
  completedParagraphs: [],
  sseFailed: false,
  jobId: null,
};
const mockSseByJob = new Map<string, object>();

jest.mock("../../useStoryAudioBatchSSE", () => ({
  __esModule: true,
  default: (batchJobId: string | null) => {
    if (!batchJobId) return mockSseIdle;
    if (!mockSseByJob.has(batchJobId)) {
      mockSseByJob.set(batchJobId, {
        status: "failed",
        completedParagraphs: [{ index: 1, audioUrl: "a-1.mp3" }],
        totalParagraphs: 3,
        sseFailed: false,
        error: "Audio generation failed.",
        jobId: batchJobId,
      });
    }
    return mockSseByJob.get(batchJobId);
  },
}));

const mockedApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

const paragraph = (
  index: number,
  text: string,
  audioUrl: string | null
): BatchParagraph => ({ index, text, audioUrl });

const response = (
  paragraphs: BatchParagraph[],
  batchJobId?: string
): BatchStoryAudioResponse => ({
  paragraphs,
  totalParagraphs: 3,
  wasTruncated: false,
  voiceId: "voice-1",
  batchJobId,
});

const storyA = response(
  [
    paragraph(0, "A0", "a-0.mp3"),
    paragraph(1, "A1", null),
    paragraph(2, "A2", null),
  ],
  "batch-a"
);
const storyB = response([
  paragraph(0, "B0", "b-0.mp3"),
  paragraph(1, "B1", "b-1.mp3"),
  paragraph(2, "B2", "b-2.mp3"),
]);

const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

let mounted: ReturnType<typeof TestRenderer.create>[] = [];
let client: QueryClient;

type Render = {
  storyId: string;
  voiceId: string;
  result: ReturnType<typeof useBatchStoryAudio>;
};

const renderReader = async () => {
  const result = {
    current: undefined as unknown as ReturnType<typeof useBatchStoryAudio>,
  };
  const renders: Render[] = [];
  const Probe = ({
    storyId,
    voiceId,
  }: {
    storyId: string;
    voiceId: string;
  }) => {
    result.current = useBatchStoryAudio(storyId, voiceId);
    renders.push({ storyId, voiceId, result: result.current });
    return null;
  };
  const tree = (storyId: string, voiceId = "voice-1") => (
    <QueryClientProvider client={client}>
      <Probe storyId={storyId} voiceId={voiceId} />
    </QueryClientProvider>
  );
  let renderer!: ReturnType<typeof TestRenderer.create>;
  await act(async () => {
    renderer = TestRenderer.create(tree("story-a"));
  });
  mounted.push(renderer);
  await settle();
  return {
    result,
    renders,
    openStory: async (storyId: string, voiceId = "voice-1") => {
      await act(async () => renderer.update(tree(storyId, voiceId)));
      await settle();
    },
  };
};

const cacheBatch = (
  storyId: string,
  voiceId: string,
  data: BatchStoryAudioResponse
) =>
  client.setQueryData(["batchStoryAudio", storyId, voiceId], {
    success: true,
    message: "ok",
    data,
  });

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockSseByJob.clear();
  mockedApiFetch.mockReset();
  mockedApiFetch.mockImplementation(async (_url, init) => {
    const { storyId } = JSON.parse(String(init?.body));
    return {
      ok: true,
      json: async () => ({
        success: true,
        message: "ok",
        data: storyId === "story-a" ? storyA : storyB,
      }),
    } as unknown as Response;
  });
  let clock = Date.parse("2026-01-01T00:00:00Z");
  jest.spyOn(Date, "now").mockImplementation(() => ++clock);
});

afterEach(async () => {
  for (const renderer of mounted) {
    await act(async () => renderer.unmount());
  }
  mounted = [];
  client.clear();
  jest.restoreAllMocks();
});

describe("useBatchStoryAudio when the reader switches story", () => {
  it("shows the new story's paragraphs instead of the previous story's", async () => {
    const reader = await renderReader();
    expect(reader.result.current.failedParagraphs).toEqual([2]);

    await reader.openStory("story-b");

    expect(reader.result.current.data?.paragraphs).toEqual(storyB.paragraphs);
  });

  it("drops the previous story's failures and error banner", async () => {
    const reader = await renderReader();
    expect(reader.result.current.batchError).not.toBeNull();

    await reader.openStory("story-b");

    expect(reader.result.current.failedParagraphs).toEqual([]);
    expect(reader.result.current.batchError).toBeNull();
  });

  it("leaves the previous story's cache entry as that story's", async () => {
    const reader = await renderReader();

    await reader.openStory("story-b");

    const cachedA = client.getQueryData<{ data: BatchStoryAudioResponse }>([
      "batchStoryAudio",
      "story-a",
      "voice-1",
    ]);
    expect(cachedA?.data.paragraphs.map((p) => p.text)).toEqual([
      "A0",
      "A1",
      "A2",
    ]);
  });
});

describe("useBatchStoryAudio first render after a switch", () => {
  const storyBMissingLast = response([
    paragraph(0, "B0", "b-0.mp3"),
    paragraph(1, "B1", "b-1.mp3"),
    paragraph(2, "B2", null),
  ]);

  const firstRenderOf = (renders: Render[], storyId: string, voiceId: string) =>
    renders.find((r) => r.storyId === storyId && r.voiceId === voiceId)?.result;

  it("never shows the previous story's audio, failures or error", async () => {
    const reader = await renderReader();
    expect(reader.result.current.failedParagraphs).toEqual([2]);
    cacheBatch("story-b", "voice-1", storyBMissingLast);

    await reader.openStory("story-b");

    const first = firstRenderOf(reader.renders, "story-b", "voice-1");
    expect(first?.data?.paragraphs).toEqual(storyBMissingLast.paragraphs);
    expect(first?.failedParagraphs).toEqual([]);
    expect(first?.batchError).toBeNull();
    expect(first?.isStillGenerating).toBe(false);
  });

  it("never shows the previous voice's audio, failures or error", async () => {
    const reader = await renderReader();
    expect(reader.result.current.failedParagraphs).toEqual([2]);
    const voiceTwo = { ...storyBMissingLast, voiceId: "voice-2" };
    cacheBatch("story-a", "voice-2", voiceTwo);

    await reader.openStory("story-a", "voice-2");

    const first = firstRenderOf(reader.renders, "story-a", "voice-2");
    expect(first?.data?.paragraphs).toEqual(voiceTwo.paragraphs);
    expect(first?.failedParagraphs).toEqual([]);
    expect(first?.batchError).toBeNull();
    expect(first?.isStillGenerating).toBe(false);
  });

  it("does not report the previous story's batch as still generating", async () => {
    mockSseByJob.set("batch-a", {
      status: "processing",
      completedParagraphs: [],
      sseFailed: false,
      jobId: "batch-a",
    });
    const reader = await renderReader();
    expect(reader.result.current.isStillGenerating).toBe(true);
    cacheBatch("story-b", "voice-1", storyBMissingLast);

    await reader.openStory("story-b");

    const first = firstRenderOf(reader.renders, "story-b", "voice-1");
    expect(first?.isStillGenerating).toBe(false);
  });
});

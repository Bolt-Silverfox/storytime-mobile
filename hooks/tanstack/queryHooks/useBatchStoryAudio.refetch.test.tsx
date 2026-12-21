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
        status: "completed",
        completedParagraphs: [{ index: 1, audioUrl: "sse-1.mp3" }],
        totalParagraphs: 3,
        sseFailed: false,
        jobId: batchJobId,
      });
    }
    return mockSseByJob.get(batchJobId);
  },
}));

const mockedApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

const paragraph = (index: number, audioUrl: string | null): BatchParagraph => ({
  index,
  text: `p${index}`,
  audioUrl,
});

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

let batchResponses: BatchStoryAudioResponse[] = [];

type HookResult = ReturnType<typeof useBatchStoryAudio>;

const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

let mounted: {
  renderer: ReturnType<typeof TestRenderer.create>;
  client: QueryClient;
}[] = [];

const renderBatchHook = async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const result = { current: undefined as unknown as HookResult };
  const Probe = ({ voiceId }: { voiceId: string }) => {
    result.current = useBatchStoryAudio("story-1", voiceId);
    return null;
  };
  const tree = (voiceId: string) => (
    <QueryClientProvider client={queryClient}>
      <Probe voiceId={voiceId} />
    </QueryClientProvider>
  );
  let renderer!: ReturnType<typeof TestRenderer.create>;
  await act(async () => {
    renderer = TestRenderer.create(tree("voice-1"));
  });
  mounted.push({ renderer, client: queryClient });
  await settle();
  return {
    result,
    queryClient,
    refetch: async () => {
      await act(async () => {
        await queryClient.invalidateQueries({
          queryKey: ["batchStoryAudio", "story-1", "voice-1"],
        });
      });
      await settle();
    },
    setVoice: async (voiceId: string) => {
      await act(async () => renderer.update(tree(voiceId)));
      await settle();
    },
  };
};

const initialBatch = response(
  [paragraph(0, "first-0.mp3"), paragraph(1, null), paragraph(2, null)],
  "batch-1"
);

const audioUrls = (paragraphs: BatchParagraph[] | undefined) =>
  paragraphs?.map((p) => p.audioUrl);

beforeEach(() => {
  mockedApiFetch.mockReset();
  mockSseByJob.clear();
  batchResponses = [initialBatch];
  mockedApiFetch.mockImplementation(
    async () =>
      ({
        ok: true,
        json: async () => ({
          success: true,
          message: "ok",
          data: batchResponses.shift(),
        }),
      }) as unknown as Response
  );
  let clock = Date.parse("2026-01-01T00:00:00Z");
  jest.spyOn(Date, "now").mockImplementation(() => ++clock);
});

afterEach(async () => {
  for (const { renderer } of mounted) {
    await act(async () => renderer.unmount());
  }
  for (const { client } of mounted) client.clear();
  mounted = [];
  jest.restoreAllMocks();
});

describe("useBatchStoryAudio batch refetch after terminal", () => {
  it("applies recovered audio when the refetch has no batch id", async () => {
    const hook = await renderBatchHook();
    expect(hook.result.current.failedParagraphs).toEqual([2]);
    batchResponses = [
      response([
        paragraph(0, "first-0.mp3"),
        paragraph(1, "server-1.mp3"),
        paragraph(2, "server-2.mp3"),
      ]),
    ];

    await hook.refetch();

    expect(audioUrls(hook.result.current.data?.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      "server-2.mp3",
    ]);
    expect(hook.result.current.failedParagraphs).toEqual([]);
  });

  it("applies recovered audio when the refetch repeats the finished batch id", async () => {
    const hook = await renderBatchHook();
    batchResponses = [
      response(
        [
          paragraph(0, "first-0.mp3"),
          paragraph(1, "server-1.mp3"),
          paragraph(2, "server-2.mp3"),
        ],
        "batch-1"
      ),
    ];

    await hook.refetch();

    expect(audioUrls(hook.result.current.data?.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      "server-2.mp3",
    ]);
    expect(hook.result.current.failedParagraphs).toEqual([]);
    expect(hook.result.current.isStillGenerating).toBe(false);
  });

  it("keeps audio the client already has when the refetch carries less", async () => {
    const hook = await renderBatchHook();
    batchResponses = [
      response([paragraph(0, null), paragraph(1, null), paragraph(2, null)]),
    ];

    await hook.refetch();

    expect(hook.result.current.data?.paragraphs).toEqual([
      paragraph(0, "first-0.mp3"),
      paragraph(1, "sse-1.mp3"),
      paragraph(2, null),
    ]);
    expect(hook.result.current.failedParagraphs).toEqual([2]);
  });

  it("fills a retained paragraph's empty text from the refetch without touching its audio", async () => {
    batchResponses = [
      response(
        [
          { index: 0, text: "", audioUrl: "first-0.mp3" },
          paragraph(1, null),
          paragraph(2, null),
        ],
        "batch-1"
      ),
    ];
    const hook = await renderBatchHook();
    batchResponses = [
      response([
        { index: 0, text: "p0", audioUrl: "other-0.mp3" },
        paragraph(1, null),
        paragraph(2, null),
      ]),
    ];

    await hook.refetch();

    expect(hook.result.current.data?.paragraphs[0]).toEqual(
      paragraph(0, "first-0.mp3")
    );
  });
});

describe("useBatchStoryAudio voice switch", () => {
  it("rehydrates cached failures when switching to a cached voice with no job id", async () => {
    const hook = await renderBatchHook();
    hook.queryClient.setQueryData(["batchStoryAudio", "story-1", "voice-2"], {
      success: true,
      message: "ok",
      data: {
        ...response([
          paragraph(0, "v2-0.mp3"),
          paragraph(1, null),
          paragraph(2, "v2-2.mp3"),
        ]),
        _failedParagraphs: [1],
        _batchError: "Some paragraphs failed to generate",
      },
    });

    await hook.setVoice("voice-2");

    expect(audioUrls(hook.result.current.data?.paragraphs)).toEqual([
      "v2-0.mp3",
      null,
      "v2-2.mp3",
    ]);
    expect(hook.result.current.failedParagraphs).toEqual([1]);
    expect(hook.result.current.isStillGenerating).toBe(false);
  });
});

describe("useBatchStoryAudio batch refetch while the batch is running", () => {
  it("keeps recovered audio when the status merge reruns in the same commit", async () => {
    mockSseByJob.set("batch-1", {
      status: "processing",
      completedParagraphs: [],
      totalParagraphs: 3,
      sseFailed: false,
      jobId: "batch-1",
    });
    const hook = await renderBatchHook();
    expect(hook.result.current.isStillGenerating).toBe(true);
    batchResponses = [
      response(
        [
          paragraph(0, "first-0.mp3"),
          paragraph(1, null),
          paragraph(2, "server-2.mp3"),
        ],
        "batch-1"
      ),
    ];

    await hook.refetch();

    expect(audioUrls(hook.result.current.data?.paragraphs)).toEqual([
      "first-0.mp3",
      null,
      "server-2.mp3",
    ]);
    expect(hook.result.current.isStillGenerating).toBe(true);
  });
});

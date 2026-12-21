import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TestRenderer, { act } from "react-test-renderer";
import apiFetch from "../../../apiFetch";
import useBatchStoryAudio, {
  BatchParagraph,
  BatchStatusResponse,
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

type SseTerminal = {
  status: "completed" | "failed";
  completedParagraphs: Array<{ index: number; audioUrl: string }>;
  totalParagraphs: number;
  sseFailed: boolean;
  error?: string;
};

const sseCompleted: SseTerminal = {
  status: "completed",
  completedParagraphs: [{ index: 1, audioUrl: "sse-1.mp3" }],
  totalParagraphs: 3,
  sseFailed: false,
};
let mockSseTerminal: SseTerminal = sseCompleted;
let mockSseByBatch: Record<string, typeof mockSseIdle> = {};
const mockSseIdle = {
  status: "connecting" as const,
  completedParagraphs: [],
  sseFailed: false,
};

jest.mock("../../useStoryAudioBatchSSE", () => ({
  __esModule: true,
  default: (batchJobId: string | null) =>
    batchJobId ? (mockSseByBatch[batchJobId] ?? mockSseTerminal) : mockSseIdle,
}));

const mockedApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

const STATUS_URL = "https://api.test/voice/story/audio/batch/status/batch-1";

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

const statusResponse = (
  completedParagraphs: BatchStatusResponse["completedParagraphs"]
): BatchStatusResponse => ({
  status: "completed",
  completedParagraphs,
  failedParagraphs: [],
  totalQueued: 3,
});

const ok = (data: unknown) =>
  ({
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => ({ success: true, message: "ok", data }),
  }) as unknown as Response;

let batchResponses: BatchStoryAudioResponse[] = [];
let statusReply: () => Promise<Response> = () =>
  Promise.resolve(ok(statusResponse([])));

const batchPosts = () =>
  mockedApiFetch.mock.calls.filter(([, init]) => init?.method === "POST");
const statusGets = () =>
  mockedApiFetch.mock.calls.filter(([url]) => url === STATUS_URL);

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

const renderBatchHook = async (
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
) => {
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
    setVoice: async (voiceId: string) => {
      await act(async () => renderer.update(tree(voiceId)));
      await settle();
    },
    unmount: async () => {
      await act(async () => renderer.unmount());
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
  mockSseTerminal = sseCompleted;
  mockSseByBatch = {};
  batchResponses = [initialBatch];
  statusReply = () => Promise.resolve(ok(statusResponse([])));
  mockedApiFetch.mockImplementation(async (url, init) => {
    if (init?.method === "POST") return ok(batchResponses.shift());
    if (url === STATUS_URL) return statusReply();
    throw new Error(`unexpected request ${String(url)}`);
  });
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

describe("useBatchStoryAudio terminal reconciliation", () => {
  it("recovers audio the stream delivered before it opened from the status endpoint", async () => {
    statusReply = () =>
      Promise.resolve(
        ok(
          statusResponse([
            { index: 1, audioUrl: "status-1.mp3" },
            { index: 2, audioUrl: "status-2.mp3" },
          ])
        )
      );

    const { result } = await renderBatchHook();

    expect(statusGets()).toHaveLength(1);
    expect(audioUrls(result.current.data?.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      "status-2.mp3",
    ]);
    expect(result.current.failedParagraphs).toEqual([]);
    expect(result.current.isStillGenerating).toBe(false);
  });

  it("reconciles with a GET and never re-posts the batch, which would re-enqueue generation", async () => {
    await renderBatchHook();

    expect(batchPosts()).toHaveLength(1);
    expect(statusGets()).toHaveLength(1);
  });

  it("keeps audio the client already has when the status endpoint reports less", async () => {
    const { result } = await renderBatchHook();

    expect(result.current.data?.paragraphs).toEqual([
      paragraph(0, "first-0.mp3"),
      paragraph(1, "sse-1.mp3"),
      paragraph(2, null),
    ]);
    expect(result.current.failedParagraphs).toEqual([2]);
  });

  it("reports the derived failures when the status read fails", async () => {
    statusReply = () => Promise.reject(new Error("network request failed"));

    const { result } = await renderBatchHook();

    expect(statusGets()).toHaveLength(1);
    expect(result.current.failedParagraphs).toEqual([2]);
  });

  it("skips the status read when the stream delivered every paragraph", async () => {
    mockSseTerminal = {
      ...sseCompleted,
      completedParagraphs: [
        { index: 1, audioUrl: "sse-1.mp3" },
        { index: 2, audioUrl: "sse-2.mp3" },
      ],
    };

    const { result } = await renderBatchHook();

    expect(statusGets()).toHaveLength(0);
    expect(result.current.failedParagraphs).toEqual([]);
  });

  it("caches the reconciled paragraphs so a remount starts from them", async () => {
    statusReply = () =>
      Promise.resolve(
        ok(statusResponse([{ index: 2, audioUrl: "status-2.mp3" }]))
      );

    const { queryClient } = await renderBatchHook();

    const cached = queryClient.getQueryData<{
      data: BatchStoryAudioResponse & { _failedParagraphs?: number[] };
    }>(["batchStoryAudio", "story-1", "voice-1"]);
    expect(audioUrls(cached?.data.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      "status-2.mp3",
    ]);
    expect(cached?.data._failedParagraphs).toBeUndefined();
  });

  it("clears the failure banner once every failed paragraph has recovered audio", async () => {
    mockSseTerminal = { ...sseCompleted, status: "failed", error: "tts down" };
    statusReply = () =>
      Promise.resolve(
        ok(statusResponse([{ index: 2, audioUrl: "status-2.mp3" }]))
      );

    const { result } = await renderBatchHook();

    expect(result.current.failedParagraphs).toEqual([]);
    expect(result.current.batchError).toBeNull();
  });
});

describe("useBatchStoryAudio stale reconciliation", () => {
  it("ignores a status read that resolves after the user retried", async () => {
    let resolveStatus!: (value: Response) => void;
    statusReply = () =>
      new Promise<Response>((resolve) => {
        resolveStatus = resolve;
      });
    const { result } = await renderBatchHook();
    batchResponses = [
      response([
        paragraph(0, "first-0.mp3"),
        paragraph(1, "sse-1.mp3"),
        paragraph(2, null),
      ]),
    ];

    await act(async () => {
      result.current.retryFailed();
    });
    await settle();
    await act(async () => {
      resolveStatus(ok(statusResponse([])));
    });
    await settle();

    expect(result.current.failedParagraphs).toEqual([]);
  });

  it("does not let a finished batch's status read finalize a newer batch", async () => {
    let resolveStatus!: (value: Response) => void;
    statusReply = () =>
      new Promise<Response>((resolve) => {
        resolveStatus = resolve;
      });
    mockSseByBatch = { "batch-2": mockSseIdle };
    const { result, queryClient } = await renderBatchHook();
    batchResponses = [
      response(
        [paragraph(0, "first-0.mp3"), paragraph(1, null), paragraph(2, null)],
        "batch-2"
      ),
    ];

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: ["batchStoryAudio", "story-1", "voice-1"],
      });
    });
    await settle();
    await act(async () => {
      resolveStatus(ok(statusResponse([])));
    });
    await settle();

    const cached = queryClient.getQueryData<{
      data: BatchStoryAudioResponse;
    }>(["batchStoryAudio", "story-1", "voice-1"]);
    expect(result.current.isStillGenerating).toBe(true);
    expect(cached?.data.batchJobId).toBe("batch-2");
  });
});

describe("useBatchStoryAudio cache when reconciliation is abandoned", () => {
  type CachedBatch = {
    data: BatchStoryAudioResponse & { _failedParagraphs?: number[] };
  };
  const cachedFor = (queryClient: QueryClient, voiceId: string) =>
    queryClient.getQueryData<CachedBatch>([
      "batchStoryAudio",
      "story-1",
      voiceId,
    ])?.data;
  const holdStatusRead = () => {
    let resolveStatus!: (value: Response) => void;
    statusReply = () =>
      new Promise<Response>((resolve) => {
        resolveStatus = resolve;
      });
    return (value: Response) =>
      act(async () => {
        resolveStatus(value);
      });
  };

  it("keeps the streamed audio and finishes the job in the cache when the reader unmounts mid-read", async () => {
    const releaseStatus = holdStatusRead();
    const first = await renderBatchHook();

    await first.unmount();
    await releaseStatus(ok(statusResponse([])));
    await settle();

    const cached = cachedFor(first.queryClient, "voice-1");
    expect(audioUrls(cached?.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      null,
    ]);
    expect(cached?.batchJobId).toBeUndefined();

    const remount = await renderBatchHook(first.queryClient);
    expect(remount.result.current.isStillGenerating).toBe(false);
    expect(audioUrls(remount.result.current.data?.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      null,
    ]);
    expect(batchPosts()).toHaveLength(1);
  });

  it("writes the streamed audio to the old voice's cache and leaves the new voice alone", async () => {
    const releaseStatus = holdStatusRead();
    const voiceTwo = response([
      paragraph(0, "v2-0.mp3"),
      paragraph(1, "v2-1.mp3"),
      paragraph(2, "v2-2.mp3"),
    ]);
    const hook = await renderBatchHook();
    batchResponses = [voiceTwo];

    await hook.setVoice("voice-2");
    await releaseStatus(
      ok(statusResponse([{ index: 2, audioUrl: "status-2.mp3" }]))
    );
    await settle();

    const oldVoice = cachedFor(hook.queryClient, "voice-1");
    expect(audioUrls(oldVoice?.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      null,
    ]);
    expect(oldVoice?.batchJobId).toBeUndefined();
    expect(hook.result.current.data?.paragraphs).toEqual(voiceTwo.paragraphs);
    expect(cachedFor(hook.queryClient, "voice-2")?.paragraphs).toEqual(
      voiceTwo.paragraphs
    );
  });
});

describe("useBatchStoryAudio batch refetch after terminal", () => {
  const refetch = async (queryClient: QueryClient) => {
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: ["batchStoryAudio", "story-1", "voice-1"],
      });
    });
    await settle();
  };

  it("applies recovered audio when the refetch has no batch id", async () => {
    const { result, queryClient } = await renderBatchHook();
    batchResponses = [
      response([
        paragraph(0, "first-0.mp3"),
        paragraph(1, "server-1.mp3"),
        paragraph(2, "server-2.mp3"),
      ]),
    ];

    await refetch(queryClient);

    expect(audioUrls(result.current.data?.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      "server-2.mp3",
    ]);
    expect(result.current.failedParagraphs).toEqual([]);
  });

  it("applies recovered audio when the refetch repeats the finished batch id", async () => {
    const { result, queryClient } = await renderBatchHook();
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

    await refetch(queryClient);

    expect(audioUrls(result.current.data?.paragraphs)).toEqual([
      "first-0.mp3",
      "sse-1.mp3",
      "server-2.mp3",
    ]);
    expect(result.current.failedParagraphs).toEqual([]);
    expect(result.current.isStillGenerating).toBe(false);
  });

  it("keeps audio the client already has when the refetch carries less", async () => {
    const { result, queryClient } = await renderBatchHook();
    batchResponses = [
      response([paragraph(0, null), paragraph(1, null), paragraph(2, null)]),
    ];

    await refetch(queryClient);

    expect(result.current.data?.paragraphs).toEqual([
      paragraph(0, "first-0.mp3"),
      paragraph(1, "sse-1.mp3"),
      paragraph(2, null),
    ]);
    expect(result.current.failedParagraphs).toEqual([2]);
  });
});

describe("useBatchStoryAudio paragraph text", () => {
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
    const { result, queryClient } = await renderBatchHook();
    batchResponses = [
      response([
        { index: 0, text: "p0", audioUrl: "other-0.mp3" },
        paragraph(1, null),
        paragraph(2, null),
      ]),
    ];

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: ["batchStoryAudio", "story-1", "voice-1"],
      });
    });
    await settle();

    expect(result.current.data?.paragraphs[0]).toEqual(
      paragraph(0, "first-0.mp3")
    );
  });
});

describe("useBatchStoryAudio batch error", () => {
  it("shows generic copy instead of a raw job-level server error and keeps the banner", async () => {
    mockSseTerminal = {
      ...sseCompleted,
      status: "failed",
      error: "Internal server error",
      completedParagraphs: [
        { index: 1, audioUrl: "sse-1.mp3" },
        { index: 2, audioUrl: "sse-2.mp3" },
      ],
    };

    const { result } = await renderBatchHook();

    expect(result.current.failedParagraphs).toEqual([]);
    expect(result.current.batchError).toBe(
      "Something went wrong. Please try again."
    );
  });
});

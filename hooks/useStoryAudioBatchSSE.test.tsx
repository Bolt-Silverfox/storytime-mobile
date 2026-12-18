import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import useStoryAudioBatchSSE from "./useStoryAudioBatchSSE";

type Listener = (event: { data?: string | null }) => void;

type MockSource = {
  url: string;
  listeners: Record<string, Listener[]>;
  emit: (name: string, data: string) => void;
};

const mockSources: MockSource[] = [];

jest.mock("react-native-sse", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation((url: string) => {
    const source = {
      url,
      listeners: {} as Record<string, Listener[]>,
      addEventListener(name: string, fn: Listener) {
        (source.listeners[name] ??= []).push(fn);
      },
      removeAllEventListeners() {
        source.listeners = {};
      },
      close: jest.fn(),
      emit(name: string, data: string) {
        (source.listeners[name] ?? []).forEach((fn) => fn({ data }));
      },
    };
    mockSources.push(source);
    return source;
  }),
}));

jest.mock("../constants", () => ({ BASE_URL: "https://api.test/api/v1" }));

jest.mock("../utils/logger", () => ({
  audioLogger: { warn: jest.fn() },
}));

type TokenRequest = {
  resolve: (token: string | null) => void;
  reject: (err: Error) => void;
};
const mockTokenRequests: TokenRequest[] = [];
jest.mock("../utils/secureTokenStorage", () => ({
  secureTokenStorage: {
    getAccessToken: () =>
      new Promise<string | null>((resolve, reject) =>
        mockTokenRequests.push({ resolve, reject })
      ),
  },
}));

let latest: ReturnType<typeof useStoryAudioBatchSSE> | undefined;
const Probe = ({ batchJobId }: { batchJobId: string | null }) => {
  latest = useStoryAudioBatchSSE(batchJobId);
  return <Text>{latest.status}</Text>;
};

beforeEach(() => {
  mockSources.length = 0;
  mockTokenRequests.length = 0;
  latest = undefined;
});

it("does not open a stream for a batch replaced before its token arrived", async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>;
  await act(async () => {
    renderer = TestRenderer.create(<Probe batchJobId="job-a" />);
  });
  await act(async () => {
    renderer.update(<Probe batchJobId="job-b" />);
  });
  expect(mockTokenRequests).toHaveLength(2);

  await act(async () => {
    mockTokenRequests[1].resolve("token");
  });
  await act(async () => {
    mockTokenRequests[0].resolve("token");
  });

  expect(mockSources.map((s) => s.url)).toEqual([
    "https://api.test/api/v1/events/jobs/job-b",
  ]);
  renderer.unmount();
});

it("ignores events from a replaced batch's stream", async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>;
  await act(async () => {
    renderer = TestRenderer.create(<Probe batchJobId="job-a" />);
  });
  await act(async () => {
    mockTokenRequests[0].resolve("token");
  });
  const stale = mockSources.find((s) => s.url.endsWith("/job-a"));
  if (!stale) throw new Error("job-a stream was not opened");

  await act(async () => {
    renderer.update(<Probe batchJobId="job-b" />);
  });
  await act(async () => {
    stale.emit(
      "progress",
      JSON.stringify({
        type: "progress",
        result: { paragraphIndex: 0, audioUrl: "https://cdn.test/a-0.mp3" },
      })
    );
    stale.emit(
      "completed",
      JSON.stringify({
        type: "completed",
        result: { totalParagraphs: 1, failedParagraphs: 0 },
      })
    );
  });

  expect(latest?.jobId).toBe("job-b");
  expect(latest?.completedParagraphs).toEqual([]);
  expect(latest?.status).toBe("connecting");
  expect(latest?.totalParagraphs).toBeUndefined();
  renderer.unmount();
});

it("does not report a setup failure from a replaced batch", async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>;
  await act(async () => {
    renderer = TestRenderer.create(<Probe batchJobId="job-a" />);
  });
  await act(async () => {
    renderer.update(<Probe batchJobId="job-b" />);
  });
  await act(async () => {
    mockTokenRequests[1].resolve("token");
    mockTokenRequests[0].reject(new Error("keychain unavailable"));
  });

  expect(latest?.jobId).toBe("job-b");
  expect(latest?.sseFailed).toBe(false);
  renderer.unmount();
});

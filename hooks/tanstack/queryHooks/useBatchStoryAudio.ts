import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import apiFetch, { ApiError } from "../../../apiFetch";
import { BASE_URL } from "../../../constants";
import { QueryResponse } from "../../../types";
import { getErrorMessage } from "../../../utils/utils";
import { audioLogger } from "../../../utils/logger";
import useStoryAudioBatchSSE from "../../useStoryAudioBatchSSE";
import {
  getUserFacingError,
  sanitizeUserFacingMessage,
} from "../../../utils/errorMessages";

export type BatchParagraph = {
  index: number;
  text: string;
  audioUrl: string | null;
};

export type AudioProvider = "elevenlabs" | "deepgram" | "edgetts";

export type BatchStoryAudioResponse = {
  paragraphs: BatchParagraph[];
  totalParagraphs: number;
  wasTruncated: boolean;
  voiceId: string;
  usedProvider?: AudioProvider | "none";
  /** Present only when the backend fell back to a different provider. */
  preferredProvider?: AudioProvider;
  /** Present when background generation is queued */
  batchJobId?: string;
  /** Count of paragraphs still generating in background */
  pendingParagraphs?: number;
};

export type BatchStatusResponse = {
  status: "processing" | "completed" | "failed";
  completedParagraphs: Array<{ index: number; audioUrl: string }>;
  failedParagraphs: number[];
  totalQueued: number;
  error?: string;
};

/** Extended cache type with failure metadata for remount rehydration */
type CachedBatchData = BatchStoryAudioResponse & {
  _failedParagraphs?: number[];
  _batchError?: string | null;
};

const NO_FAILED_PARAGRAPHS: number[] = [];
const BATCH_EXPIRED_MESSAGE = "Audio generation failed.";

const useBatchStoryAudio = (storyId: string, voiceId: string | null) => {
  const queryClient = useQueryClient();
  const [batchJobId, setBatchJobId] = useState<string | null>(null);
  const [mergedParagraphs, setMergedParagraphs] = useState<
    BatchParagraph[] | null
  >(null);
  const mergedParagraphsRef = useRef<BatchParagraph[] | null>(null);
  const [failedParagraphs, setFailedParagraphs] = useState<number[]>([]);
  const [batchError, setBatchError] = useState<string | null>(null);
  // Keep ref in sync with state for reading outside setters
  useEffect(() => {
    mergedParagraphsRef.current = mergedParagraphs;
  }, [mergedParagraphs]);

  const prevVoiceRef = useRef<string | null>(voiceId);
  const prevStoryRef = useRef<string>(storyId);
  const currentOwner = JSON.stringify([storyId, voiceId]);
  const [stateOwner, setStateOwner] = useState(currentOwner);
  const lastInitializedBatchIdRef = useRef<string | null>(null);
  const lastDataUpdatedAtRef = useRef<number>(0);

  // Reset state when the story or voice changes
  useEffect(() => {
    if (voiceId !== prevVoiceRef.current || storyId !== prevStoryRef.current) {
      prevVoiceRef.current = voiceId;
      prevStoryRef.current = storyId;
      setStateOwner(JSON.stringify([storyId, voiceId]));
      setBatchJobId(null);
      setMergedParagraphs(null);
      setFailedParagraphs([]);
      setBatchError(null);
      // SYNCHRONOUSLY, not via the [mergedParagraphs] sync effect below. That
      // effect runs after the re-render, and `syncToCache` changes identity with
      // `voiceId`, so the status effect re-runs FIRST — reading this ref while it
      // still held the previous voice's paragraphs, merging them, and writing
      // them straight back. The reset then looked complete while the old audio
      // was still in the ref, and a failed index for the NEW voice that matched
      // one of those positions was filtered out of `effectiveFailedParagraphs`,
      // hiding the failure and the Retry banner.
      mergedParagraphsRef.current = null;
      lastInitializedBatchIdRef.current = null;
      lastDataUpdatedAtRef.current = 0;
    }
  }, [storyId, voiceId]);

  // Phase 1: Initial batch fetch
  const batchQuery = useQuery({
    queryKey: ["batchStoryAudio", storyId, voiceId],
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
    enabled: !!storyId && !!voiceId,
    queryFn: () => fetchBatchAudio(storyId, voiceId!),
    select: (res) => res?.data,
    // Access denials (403) are deterministic — retrying can't succeed.
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 3,
  });

  // When batch response arrives, capture batchJobId and initialize merged paragraphs
  // Only seed once per unique batch response — use ref to prevent re-initialization
  // after batchJobId is cleared on completion. Gate on dataUpdatedAt to avoid
  // re-seeding stale cached data after retryFailed() clears local state.
  useEffect(() => {
    if (
      batchQuery.data &&
      batchQuery.dataUpdatedAt > lastDataUpdatedAtRef.current
    ) {
      const newJobId = batchQuery.data.batchJobId ?? null;
      if (
        lastDataUpdatedAtRef.current === 0 ||
        mergedParagraphs === null ||
        (newJobId && newJobId !== lastInitializedBatchIdRef.current)
      ) {
        lastDataUpdatedAtRef.current = batchQuery.dataUpdatedAt;
        setMergedParagraphs(batchQuery.data.paragraphs);
        setBatchJobId(newJobId);
        lastInitializedBatchIdRef.current = newJobId;
        // Rehydrate or clear failed paragraphs and batch error from cache
        const cached = batchQuery.data as CachedBatchData;
        setFailedParagraphs(
          cached._failedParagraphs?.length ? cached._failedParagraphs : []
        );
        setBatchError(cached._batchError ?? null);
      } else {
        lastDataUpdatedAtRef.current = batchQuery.dataUpdatedAt;
        const prev = mergedParagraphsRef.current;
        if (prev) {
          const recovered = applyRecoveredAudio(
            prev,
            batchQuery.data.paragraphs
          );
          mergedParagraphsRef.current = recovered;
          setMergedParagraphs(recovered);
        }
      }
    }
    // `voiceId` is a dependency because the effect records it on the ref above.
    // Re-running on a voice change is harmless and in fact wanted: the
    // dataUpdatedAt gate still applies, and the voice reset sets
    // lastDataUpdatedAtRef to 0 so the new voice's response seeds exactly once.
  }, [batchQuery.data, batchQuery.dataUpdatedAt, mergedParagraphs, voiceId]);

  // Phase 2 (primary): stream completed paragraphs over SSE instead of polling.
  const sse = useStoryAudioBatchSSE(batchJobId);

  // Phase 2 (fallback): poll ONLY when the SSE stream can't be established.
  const pollingQuery = useQuery({
    queryKey: ["batchStatus", batchJobId],
    enabled: !!batchJobId && sse.sseFailed,
    queryFn: () => fetchBatchStatus(batchJobId!),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === "completed" || status === "failed") return false;
      return 3000;
    },
    staleTime: 0,
    gcTime: 0,
    structuralSharing: false,
  });

  // Whether the SSE stream is the live source (vs the poll fallback).
  const usingSSE = !!batchJobId && !sse.sseFailed;

  // Normalize whichever source is live into the BatchStatusResponse shape the
  // merge effect already understands. SSE `failedParagraphs` indices are
  // reconciled in the effect at terminal (the stream reports only a count).
  // `jobId` rides along so the effect below can reject status from another batch.
  const statusData: (BatchStatusResponse & { jobId: string | null }) | null =
    useMemo(() => {
      if (usingSSE) {
        const mapped: BatchStatusResponse["status"] =
          sse.status === "completed"
            ? "completed"
            : sse.status === "failed"
              ? "failed"
              : "processing";
        return {
          status: mapped,
          completedParagraphs: sse.completedParagraphs,
          failedParagraphs: [],
          totalQueued:
            sse.totalParagraphs ?? batchQuery.data?.totalParagraphs ?? 0,
          error: sse.error,
          // From the hook's STATE, not from `batchJobId`: the two differ in exactly
          // the render where the batch changes, which is the case that matters.
          jobId: sse.jobId,
        };
      }
      // The polling query is keyed on `batchJobId`, so its data belongs to it.
      return pollingQuery.data
        ? { ...pollingQuery.data, jobId: batchJobId }
        : null;
    }, [
      usingSSE,
      sse.status,
      sse.completedParagraphs,
      sse.totalParagraphs,
      sse.error,
      sse.jobId,
      pollingQuery.data,
      batchJobId,
      batchQuery.data?.totalParagraphs,
    ]);

  // Merge newly completed paragraphs into the list.
  // Returns the merged result synchronously so callers can pass it to syncToCache.
  const mergeParagraphs = useCallback(
    (statusData: BatchStatusResponse): BatchParagraph[] | null => {
      const prev = mergedParagraphsRef.current;
      if (!prev) return null;

      const updated = [...prev];
      let changed = false;

      for (const completed of statusData.completedParagraphs) {
        const existingIdx = updated.findIndex(
          (p) => p.index === completed.index
        );
        if (existingIdx !== -1 && !updated[existingIdx].audioUrl) {
          updated[existingIdx] = {
            ...updated[existingIdx],
            audioUrl: completed.audioUrl,
          };
          changed = true;
        } else if (existingIdx === -1) {
          const originalParagraph = batchQuery.data?.paragraphs.find(
            (p) => p.index === completed.index
          );
          if (!originalParagraph) {
            // eslint-disable-next-line no-console -- legitimate runtime diagnostic for missing paragraph data
            console.warn(
              `[useBatchStoryAudio] No original paragraph found for index ${completed.index}`
            );
          }
          updated.push({
            index: completed.index,
            text: originalParagraph?.text ?? "",
            audioUrl: completed.audioUrl,
          });
          changed = true;
        }
      }

      const result = changed ? updated.sort((a, b) => a.index - b.index) : prev;
      mergedParagraphsRef.current = result;
      setMergedParagraphs(result);
      return result;
    },
    [batchQuery.data?.paragraphs]
  );

  // Sync merged paragraphs back to query cache so remounts get complete data
  const syncToCache = useCallback(
    (paragraphs: BatchParagraph[], failed: number[], error: string | null) => {
      const queryKey = ["batchStoryAudio", storyId, voiceId];
      queryClient.setQueryData<QueryResponse<CachedBatchData>>(
        queryKey,
        (old) => {
          if (!old?.data) return old;
          return {
            ...old,
            data: {
              ...old.data,
              paragraphs,
              batchJobId: undefined,
              pendingParagraphs: 0,
              _failedParagraphs: failed.length > 0 ? failed : undefined,
              _batchError: error ?? undefined,
            },
          };
        }
      );
    },
    [queryClient, storyId, voiceId]
  );

  useEffect(() => {
    if (!statusData) return;
    // REJECT STATUS FROM ANOTHER JOB. Keyed on the job, not the voice: an earlier
    // version of this gate compared a voice ref that the voice-change effect had
    // already advanced to the new voice, so it passed in precisely the window it
    // was meant to close. The job is the thing `statusData` actually belongs to.
    if (
      statusData.jobId !== batchJobId ||
      statusData.jobId !== lastInitializedBatchIdRef.current
    )
      return;

    const merged = mergeParagraphs(statusData);
    const isTerminal =
      statusData.status === "completed" || statusData.status === "failed";

    // Failed indices: authoritative when polling. Over SSE the stream reports
    // only a COUNT, so at terminal we derive indices from any position that
    // never received audio (the backend guarantees no more will arrive).
    let failed = statusData.failedParagraphs ?? [];
    if (usingSSE && isTerminal) {
      const total =
        statusData.totalQueued || batchQuery.data?.totalParagraphs || 0;
      const source = merged ?? mergedParagraphsRef.current ?? [];
      const derived: number[] = [];
      for (let i = 0; i < total; i++) {
        const p = source.find((x) => x.index === i);
        if (!p || !p.audioUrl) derived.push(i);
      }
      failed = derived;
    }
    setFailedParagraphs(failed);

    // Capture error message on failure
    if (statusData.status === "failed" && statusData.error) {
      setBatchError(statusData.error);
    }

    // Stop the subscription when the batch is done and sync final state to
    // cache. Deliberately no invalidateQueries here: a stale "failed" verdict
    // (a late SSE event landing after terminal leaves an index looking
    // audio-less) is NOT corrected by refetching, because the batch endpoint is
    // a POST that ENQUEUES generation and hands back a NEW batchJobId — a
    // refetch re-queues TTS and starts another batch rather than re-reading the
    // finished one, and the new id defeats any id-keyed loop guard.
    // `effectiveFailedParagraphs` below is what clears the stale list: it drops
    // any index that now has audio, whether it arrived late, from a retry, or
    // from the query cache.
    if (isTerminal) {
      setBatchJobId(null);
      if (merged) {
        syncToCache(
          merged,
          failed,
          statusData.status === "failed" ? (statusData.error ?? null) : null
        );
      }
    }
  }, [
    statusData,
    usingSSE,
    mergeParagraphs,
    syncToCache,
    batchJobId,
    batchQuery.data?.totalParagraphs,
  ]);

  // Stop polling only on terminal errors (404 = expired batch)
  // Transient failures (5xx, network) are retried by TanStack Query
  useEffect(() => {
    if (pollingQuery.isError && pollingQuery.error) {
      if (
        pollingQuery.error instanceof ApiError &&
        pollingQuery.error.status === 404
      ) {
        const polledJobId = batchJobId;
        setBatchJobId((current) => (current === polledJobId ? null : current));
        if (mergedParagraphsRef.current?.some((p) => !p.audioUrl)) {
          setBatchError(BATCH_EXPIRED_MESSAGE);
        }
      }
    }
  }, [pollingQuery.isError, pollingQuery.error, batchJobId]);

  const retryFailed = useCallback(() => {
    setFailedParagraphs([]);
    setBatchError(null);
    setMergedParagraphs(null);
    setBatchJobId(null);
    lastInitializedBatchIdRef.current = null;
    // Don't reset lastDataUpdatedAtRef — invalidateQueries will trigger a fresh
    // fetch with a new dataUpdatedAt, which naturally passes the guard in the
    // seeding effect. Resetting to 0 would cause stale cached data to re-seed.
    queryClient.invalidateQueries({
      queryKey: ["batchStoryAudio", storyId, voiceId],
    });
  }, [queryClient, storyId, voiceId]);

  const ownsState = stateOwner === currentOwner;
  const ownedParagraphs = ownsState ? mergedParagraphs : null;
  const ownedFailed = ownsState ? failedParagraphs : NO_FAILED_PARAGRAPHS;
  const ownedError = ownsState ? batchError : null;

  // `failedParagraphs` is only ever written while a batch is in flight: at
  // terminal the hook clears `batchJobId`, `statusData` goes null, and the
  // merge effect early-returns, so the list is frozen at its terminal snapshot.
  // Any paragraph whose audio lands after that — a late SSE event already
  // merged in, a retry, or rehydration from the query cache — stayed marked as
  // failed, leaving "N paragraphs failed to generate" on screen over audio that
  // plays fine. Derive the exposed list so an index with audio is never
  // reported as failed.
  const effectiveFailedParagraphs = useMemo(() => {
    if (ownedFailed.length === 0) return ownedFailed;
    const paragraphs = ownedParagraphs ?? batchQuery.data?.paragraphs;
    if (!paragraphs) return ownedFailed;
    return ownedFailed.filter(
      (index) => !paragraphs.find((p) => p.index === index)?.audioUrl
    );
  }, [ownedFailed, ownedParagraphs, batchQuery.data?.paragraphs]);

  // True when per-paragraph failures were reported and all of them have since
  // gained audio. Distinct from "no failed indices", which is also what a
  // job-level failure looks like.
  const hasResolvedAllFailures =
    ownedFailed.length > 0 && effectiveFailedParagraphs.length === 0;

  // Build the final data object with merged paragraphs
  const data = batchQuery.data
    ? {
        ...batchQuery.data,
        paragraphs: ownedParagraphs ?? batchQuery.data.paragraphs,
      }
    : undefined;

  return {
    data,
    isLoading: batchQuery.isLoading,
    isError: batchQuery.isError,
    isStillGenerating: ownsState && !!batchJobId,
    pollingError: pollingQuery.error,
    failedParagraphs: effectiveFailedParagraphs,
    retryFailed,
    // Suppress the banner ONLY when we know the failure was per-paragraph and
    // every one of those paragraphs has since gained audio — then it is noise.
    // A job-level failure reports no indices at all ({status: "failed", error,
    // failedParagraphs: []}); keying on `effectiveFailedParagraphs` alone would
    // hide it, leaving the user with no message and no Retry.
    // Sanitised here rather than at each setter: `batchError` is fed from the
    // SSE `failed` payload, the polled status body AND the query cache, and
    // this is the single point every one of them passes through on its way to
    // the banner in StoryContentContainer.
    batchError:
      hasResolvedAllFailures || !ownedError
        ? null
        : sanitizeUserFacingMessage(ownedError, "Audio generation failed."),
    initialError: batchQuery.error
      ? getUserFacingError(batchQuery.error)
      : null,
    // 403 = access denial (e.g. premium voice) — callers can recover by
    // switching to an accessible voice instead of showing a dead-end error.
    isAccessDenied:
      batchQuery.error instanceof ApiError && batchQuery.error.status === 403,
  };
};

export default useBatchStoryAudio;

const applyRecoveredAudio = (
  retained: BatchParagraph[],
  refetched: BatchParagraph[]
): BatchParagraph[] => {
  const byIndex = new Map(retained.map((p) => [p.index, p]));
  let changed = false;
  for (const fresh of refetched) {
    const existing = byIndex.get(fresh.index);
    if (!existing) {
      byIndex.set(fresh.index, fresh);
      changed = true;
      continue;
    }
    const audioUrl = existing.audioUrl || fresh.audioUrl;
    const text = existing.text || fresh.text;
    if (audioUrl !== existing.audioUrl || text !== existing.text) {
      byIndex.set(fresh.index, { ...existing, audioUrl, text });
      changed = true;
    }
  }
  if (!changed) return retained;
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
};

const fetchBatchAudio = async (storyId: string, voiceId: string) => {
  try {
    audioLogger.debug(
      `fetchBatchAudio called with storyId: ${storyId}, voiceId: ${voiceId}`
    );
    const request = await apiFetch(`${BASE_URL}/voice/story/audio/batch`, {
      method: "POST",
      body: JSON.stringify({ storyId, voiceId }),
    });
    const response: QueryResponse<BatchStoryAudioResponse> =
      await request.json();
    if (!response.success) throw new Error(response.message);
    return response;
  } catch (err) {
    // 403 is an expected business rejection (e.g. premium-voice access), not a
    // defect — log at warn so it doesn't surface as a Sentry error. The reader
    // recovers by falling back to an accessible voice.
    if (err instanceof ApiError && err.status === 403) {
      audioLogger.warn(`fetchBatchAudio denied:`, err);
      // Rethrow unchanged so callers can detect the denial by status.
      throw err;
    }
    audioLogger.error(`fetchBatchAudio error:`, err);
    throw new Error(getErrorMessage(err), { cause: err });
  }
};

const fetchBatchStatus = async (
  batchJobId: string
): Promise<BatchStatusResponse> => {
  const request = await apiFetch(
    `${BASE_URL}/voice/story/audio/batch/status/${batchJobId}`
  );
  if (!request.ok) {
    throw new ApiError(
      `${request.status}: ${request.statusText}`,
      request.status
    );
  }
  const response: QueryResponse<BatchStatusResponse> = await request.json();
  if (!response.success) throw new Error(response.message);
  return response.data;
};

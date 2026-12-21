import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import apiFetch, { ApiError } from "../../../apiFetch";
import { BASE_URL } from "../../../constants";
import { QueryResponse } from "../../../types";
import { sanitizeUserFacingMessage } from "../../../utils/errorMessages";
import { getErrorMessage } from "../../../utils/utils";
import { audioLogger } from "../../../utils/logger";
import useStoryAudioBatchSSE from "../../useStoryAudioBatchSSE";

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
  const lastInitializedBatchIdRef = useRef<string | null>(null);
  const lastDataUpdatedAtRef = useRef<number>(0);
  const terminalReconcileRef = useRef(0);

  // Reset state when voice changes
  useEffect(() => {
    if (voiceId !== prevVoiceRef.current) {
      prevVoiceRef.current = voiceId;
      setBatchJobId(null);
      setMergedParagraphs(null);
      setFailedParagraphs([]);
      setBatchError(null);
      lastInitializedBatchIdRef.current = null;
      lastDataUpdatedAtRef.current = 0;
    }
  }, [voiceId]);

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
        mergedParagraphs === null ||
        (newJobId && newJobId !== lastInitializedBatchIdRef.current)
      ) {
        lastDataUpdatedAtRef.current = batchQuery.dataUpdatedAt;
        terminalReconcileRef.current++;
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
        const refetched = batchQuery.data.paragraphs;
        setMergedParagraphs((prev) =>
          prev ? applyRecoveredAudio(prev, refetched) : prev
        );
      }
    }
  }, [batchQuery.data, batchQuery.dataUpdatedAt, mergedParagraphs]);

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
  const statusData: BatchStatusResponse | null = useMemo(() => {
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
      };
    }
    return pollingQuery.data ?? null;
  }, [
    usingSSE,
    sse.status,
    sse.completedParagraphs,
    sse.totalParagraphs,
    sse.error,
    pollingQuery.data,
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

    const merged = mergeParagraphs(statusData);
    const isTerminal =
      statusData.status === "completed" || statusData.status === "failed";

    // Failed indices: authoritative when polling. Over SSE the stream reports
    // only a COUNT, so at terminal we derive indices from any position that
    // never received audio (the backend guarantees no more will arrive).
    let failed = statusData.failedParagraphs ?? [];
    const total =
      statusData.totalQueued || batchQuery.data?.totalParagraphs || 0;
    if (usingSSE && isTerminal) {
      failed = paragraphsMissingAudio(
        merged ?? mergedParagraphsRef.current ?? [],
        total
      );
    }

    // Capture error message on failure
    if (statusData.status === "failed" && statusData.error) {
      setBatchError(statusData.error);
    }

    if (!isTerminal) {
      setFailedParagraphs(failed);
      return;
    }

    // Stop the subscription when the batch is done and sync final state to
    // cache. Deliberately no invalidateQueries here: the batch endpoint is a
    // POST that ENQUEUES generation and hands back a NEW batchJobId, so a
    // refetch re-queues TTS instead of re-reading the finished batch.
    const finishedBatchId = batchJobId;
    const terminalError =
      statusData.status === "failed" ? (statusData.error ?? null) : null;
    setBatchJobId(null);

    if (merged) {
      syncToCache(merged, failed, terminalError);
    }

    // The stream does not replay events sent before it opened, so a paragraph
    // that finished before the subscription looks failed here. Re-read the
    // finished batch once from the status endpoint (a GET) before reporting.
    if (usingSSE && failed.length > 0 && finishedBatchId) {
      const reconcileId = ++terminalReconcileRef.current;
      fetchBatchStatus(finishedBatchId)
        .then((status) => status.completedParagraphs)
        .catch((err) => {
          audioLogger.warn(`batch status reconcile failed:`, err);
          return [];
        })
        .then((recovered) => {
          if (reconcileId !== terminalReconcileRef.current) return;
          const reconciled = applyRecoveredAudio(
            mergedParagraphsRef.current ?? merged ?? [],
            recovered
          );
          const stillFailed = paragraphsMissingAudio(reconciled, total);
          mergedParagraphsRef.current = reconciled;
          setMergedParagraphs(reconciled);
          setFailedParagraphs(failed);
          syncToCache(
            reconciled,
            stillFailed,
            stillFailed.length > 0 ? terminalError : null
          );
        });
      return;
    }

    setFailedParagraphs(failed);
  }, [
    statusData,
    usingSSE,
    mergeParagraphs,
    syncToCache,
    batchQuery.data?.totalParagraphs,
    batchJobId,
  ]);

  useEffect(() => {
    const reconcile = terminalReconcileRef;
    return () => {
      reconcile.current++;
    };
  }, [voiceId]);

  // Stop polling only on terminal errors (404 = expired batch)
  // Transient failures (5xx, network) are retried by TanStack Query
  useEffect(() => {
    if (pollingQuery.isError && pollingQuery.error) {
      const message = pollingQuery.error.message ?? "";
      const lower = message.toLowerCase();
      const isTerminal = lower.includes("404") || lower.includes("not found");
      if (isTerminal) {
        setBatchJobId(null);
      }
    }
  }, [pollingQuery.isError, pollingQuery.error]);

  const retryFailed = useCallback(() => {
    terminalReconcileRef.current++;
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

  // `failedParagraphs` is only ever written while a batch is in flight: at
  // terminal the hook clears `batchJobId`, `statusData` goes null, and the
  // merge effect early-returns, so the list is frozen at its terminal snapshot.
  // Any paragraph whose audio lands after that — a late SSE event already
  // merged in, a retry, or rehydration from the query cache — stayed marked as
  // failed, leaving "N paragraphs failed to generate" on screen over audio that
  // plays fine. Derive the exposed list so an index with audio is never
  // reported as failed.
  const effectiveFailedParagraphs = useMemo(() => {
    if (failedParagraphs.length === 0) return failedParagraphs;
    const paragraphs = mergedParagraphs ?? batchQuery.data?.paragraphs;
    if (!paragraphs) return failedParagraphs;
    return failedParagraphs.filter(
      (index) => !paragraphs.find((p) => p.index === index)?.audioUrl
    );
  }, [failedParagraphs, mergedParagraphs, batchQuery.data?.paragraphs]);

  // True when per-paragraph failures were reported and all of them have since
  // gained audio. Distinct from "no failed indices", which is also what a
  // job-level failure looks like.
  const hasResolvedAllFailures =
    failedParagraphs.length > 0 && effectiveFailedParagraphs.length === 0;

  // Build the final data object with merged paragraphs
  const data = batchQuery.data
    ? {
        ...batchQuery.data,
        paragraphs: mergedParagraphs ?? batchQuery.data.paragraphs,
      }
    : undefined;

  return {
    data,
    isLoading: batchQuery.isLoading,
    isError: batchQuery.isError,
    isStillGenerating: !!batchJobId,
    pollingError: pollingQuery.error,
    failedParagraphs: effectiveFailedParagraphs,
    retryFailed,
    // Suppress the banner ONLY when we know the failure was per-paragraph and
    // every one of those paragraphs has since gained audio — then it is noise.
    // A job-level failure reports no indices at all ({status: "failed", error,
    // failedParagraphs: []}); keying on `effectiveFailedParagraphs` alone would
    // hide it, leaving the user with no message and no Retry.
    batchError:
      hasResolvedAllFailures || !batchError
        ? null
        : sanitizeUserFacingMessage(batchError),
    initialError: batchQuery.error?.message ?? null,
    // 403 = access denial (e.g. premium voice) — callers can recover by
    // switching to an accessible voice instead of showing a dead-end error.
    isAccessDenied:
      batchQuery.error instanceof ApiError && batchQuery.error.status === 403,
  };
};

export default useBatchStoryAudio;

const paragraphsMissingAudio = (
  paragraphs: BatchParagraph[],
  total: number
): number[] => {
  const missing: number[] = [];
  for (let i = 0; i < total; i++) {
    if (!paragraphs.find((p) => p.index === i)?.audioUrl) missing.push(i);
  }
  return missing;
};

const applyRecoveredAudio = (
  retained: BatchParagraph[],
  incoming: Array<{ index: number; audioUrl: string | null; text?: string }>
): BatchParagraph[] => {
  const byIndex = new Map(retained.map((p) => [p.index, p]));
  let changed = false;
  for (const fresh of incoming) {
    const existing = byIndex.get(fresh.index);
    if (!existing) {
      byIndex.set(fresh.index, {
        index: fresh.index,
        text: fresh.text ?? "",
        audioUrl: fresh.audioUrl,
      });
      changed = true;
      continue;
    }
    const audioUrl = existing.audioUrl || fresh.audioUrl;
    const text = existing.text || fresh.text || "";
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
    throw new Error(`${request.status}: ${request.statusText}`);
  }
  const response: QueryResponse<BatchStatusResponse> = await request.json();
  if (!response.success) throw new Error(response.message);
  return response.data;
};

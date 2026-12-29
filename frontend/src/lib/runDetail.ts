import { useCallback, useState } from 'react';

/**
 * What the server answered about one run, kept with the id of that run: a better score of the same run
 * replaces the answers one by one and nothing disappears meanwhile, while another run starts empty in the
 * same render (design D9.3). Without a run id nothing is shown.
 */
export function useRunDetail<T extends object>(
  runId: string | undefined,
): [Partial<T>, (runId: string, answer: Partial<T>) => void] {
  const [detail, setDetail] = useState<{ runId: string; answers: Partial<T> }>();
  const keep = useCallback(
    (id: string, answer: Partial<T>) =>
      setDetail((d) => ({ runId: id, answers: { ...(d?.runId === id ? d.answers : {}), ...answer } })),
    [],
  );
  return [runId && detail?.runId === runId ? detail.answers : {}, keep];
}

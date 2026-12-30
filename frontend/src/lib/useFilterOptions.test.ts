import { renderHook, waitFor } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type FilterOptions, type SheetQuery } from '../api/client';
import { useFilterOptions } from './useFilterOptions';

const FORMER = 'former';
const LATTER = 'latter';
/** With a filter chosen, so the narrowed values and those of the whole timetable are two calls. */
const QUERY: SheetQuery = { group: '1' };
const offered = (department: string) => ({ departments: [department], teachers: [] }) as unknown as FilterOptions;

describe('useFilterOptions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['answers', (values: FilterOptions) => ({ data: values, error: undefined, response: new Response() }), 'latter only'],
    ['fails', () => ({ data: undefined, error: {}, response: new Response(null, { status: 500 }) }), undefined],
  ])('offers nothing of the former timetable when its answer comes before the effects of the new one, which then %s (#518)', async (_, end, expected) => {
    const calls: { id: string; narrowed: boolean; finish: (value: unknown) => void }[] = [];
    vi.spyOn(api, 'GET').mockImplementation(((_path: string, init: { params: { path: { timetableId: string }; query: SheetQuery } }) =>
      new Promise((finish) => calls.push({ id: init.params.path.timetableId, narrowed: !!init.params.query.group, finish }))) as never);
    const narrowed = (id: string) => calls.find((c) => c.id === id && c.narrowed);

    const { result } = renderHook(() => {
      const [runId, setRunId] = useState(FORMER);
      // Drawn, but the effects of the former timetable are not yet cleaned up.
      useLayoutEffect(() => {
        if (runId === LATTER) narrowed(FORMER)?.finish({ data: offered('former'), error: undefined, response: new Response() });
      }, [runId]);
      return { ...useFilterOptions(runId, QUERY), setRunId };
    });
    // Without act, which would run the effects at once and close the gap this test is about.
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    result.current.setRunId(LATTER);

    await waitFor(() => expect(narrowed(LATTER)).toBeDefined());
    expect(result.current).toMatchObject({ options: undefined, loading: true });

    narrowed(LATTER)?.finish(end(offered('latter only')));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.options?.departments).toEqual(expected && [expected]);
  });
});

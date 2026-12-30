import { screen } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { ClassMatchesLine } from './ClassMatchesLine';

const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

afterEach(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('does not show an answer that comes after the next choice was drawn but before the cleanup (#518)', async () => {
  // Without act, which would run the cleanup of the effect at once and hide the gap.
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  const release: Record<string, () => void> = {};
  vi.spyOn(api, 'GET').mockImplementation(((_: string, init: { params: { path: { timetableId: string } } }) => {
    const id = init.params.path.timetableId;
    return new Promise((resolve) => {
      release[id] = () =>
        resolve({ data: { recognised: id === 'a' ? 111 : 222, added: 0, removed: 0 }, response: new Response() });
    });
  }) as never);
  function Page({ id }: { id: string }) {
    useLayoutEffect(() => {
      if (id === 'b') release.a();
    }, [id]);
    return <ClassMatchesLine timetableId={id} datasetId="d" partTime={false} />;
  }
  const seen: string[] = [];
  new MutationObserver(() => seen.push(document.body.textContent)).observe(document.body, {
    subtree: true, childList: true, characterData: true,
  });
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  root.render(<Page id="a" />);
  await vi.waitFor(() => expect(release.a).toBeDefined());
  root.render(<Page id="b" />);
  await vi.waitFor(() => expect(release.b).toBeDefined());
  release.b();
  await screen.findByText('222 занятия са разпознати, 0 са нови, 0 отпадат.');
  expect(seen.join()).not.toContain('111');
  root.unmount();
});

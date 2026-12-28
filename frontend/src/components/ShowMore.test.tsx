import { fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';
import { useShowMore } from './ShowMore';

function Rows({ total, resetKey, clickAtOnce = false }: { total: number; resetKey?: string; clickAtOnce?: boolean }) {
  const { visible, more } = useShowMore(total, resetKey);
  const box = useRef<HTMLDivElement>(null);
  // A layout effect runs after the button is in the page and before the other effects of the first drawing.
  useLayoutEffect(() => {
    if (clickAtOnce) box.current?.querySelector('button')?.click();
  }, [clickAtOnce]);
  return (
    <div ref={box}>
      <p>Видими: {visible}</p>
      {more}
    </div>
  );
}

describe('useShowMore', () => {
  it('keeps a click that comes as soon as the button is drawn', () => {
    render(<Rows total={120} clickAtOnce />);
    expect(screen.getByText('Видими: 100')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Покажи още (20 оставащи)' })).toBeInTheDocument();
  });

  it('starts again with every new key, also with one that was there before', () => {
    const { rerender } = render(<Rows total={120} resetKey="а" />);
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (70 оставащи)' }));
    expect(screen.getByText('Видими: 100')).toBeInTheDocument();
    for (const key of ['б', 'а']) {
      rerender(<Rows total={120} resetKey={key} />);
      expect(screen.getByText('Видими: 50')).toBeInTheDocument();
    }
  });
});

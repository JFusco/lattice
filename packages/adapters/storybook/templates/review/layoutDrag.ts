import type { DragEvent } from 'react';
import type { Move, Slot } from './layout';

export interface DropTarget {
  move: Move;
  anchor?: string;
  edge?: 'top' | 'right' | 'bottom' | 'left';
}

export function findDropTarget(
  event: DragEvent<HTMLDivElement>,
  slot: Slot,
  order: string[],
  moves: Move[],
): DropTarget | undefined {
  const zone = event.currentTarget;
  if (!(event.target instanceof Element) || event.target.closest('[data-layout-drop-slot]') !== zone)
    return;
  if (!moves.length) return;
  if (!order.length) return { move: moves[0] };

  const items = [...zone.querySelectorAll<HTMLElement>('.layout-placement')].filter(
    (item) => item.closest('[data-layout-drop-slot]') === zone,
  );
  const frame = items[0]?.parentElement;
  if (!frame) return;
  const style = getComputedStyle(frame);
  const row = slot.axis === 'row' && !style.flexDirection.startsWith('column');
  const reverse = row
    ? (style.direction === 'rtl') !== (style.flexDirection === 'row-reverse')
    : style.flexDirection === 'column-reverse';
  const pointer = row ? event.clientX : event.clientY;
  const before = items.findIndex((item) => {
    const rect = item.getBoundingClientRect();
    const middle = row ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
    return reverse ? pointer > middle : pointer < middle;
  });
  const from = order.indexOf(moves[0].uid);
  const gap = before < 0 ? items.length : before;
  const position = from >= 0 && from < gap ? gap - 1 : gap;
  const move = moves.find((item) => item.position === position);
  if (!move) return;
  const leading = (before >= 0) !== reverse;
  const edge = row ? (leading ? 'left' : 'right') : (leading ? 'top' : 'bottom');
  return { move, anchor: order[before < 0 ? items.length - 1 : before], edge };
}

export function setDragPreview(event: DragEvent<HTMLButtonElement>, label: string) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;
  const text = label.length > 42 ? label.slice(0, 41) + '…' : label;
  context.font = '600 14px system-ui';
  canvas.width = Math.ceil(context.measureText(text).width) + 28;
  canvas.height = 36;
  context.fillStyle = '#173b2c';
  context.beginPath();
  context.roundRect(0, 0, canvas.width, canvas.height, 6);
  context.fill();
  context.font = '600 14px system-ui';
  context.fillStyle = '#fff';
  context.textBaseline = 'middle';
  context.fillText(text, 14, 18);
  event.dataTransfer.setDragImage(canvas, 14, 18);
}

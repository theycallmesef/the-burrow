import { describe, expect, test } from 'bun:test';
import { placeRoomName, ROOM_NAME_CLEAR, ROOM_NAME_LINE_EM, roomOutline, wrapName } from '../client/src/screens/map-room-names.ts';
import { MAP_PLAN } from '../server/modules/map/plan.ts';
import { ROOMS } from '../server/modules/map/rooms.ts';
import { STRESS_ROOM } from '../server/demo/stress.ts';

/** Every letter as wide as the widest face prints one: 15 units, at 20 units of type. */
const measure = (line: string) => [...line].length * 15;
const size = 20;
const kitchen = { at: { x: 514, y: 294 }, outline: roomOutline('kitchen'), size, measure };

/** The box a placed name prints in. */
const box = ({ lines, y, scale }: { lines: string[]; y: number; scale: number }, x: number) => {
  const w = Math.max(...lines.map(measure)) * scale, h = lines.length * size * scale * ROOM_NAME_LINE_EM;
  return { left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 };
};

describe('room names on the portal Map (#168)', () => {
  test('a name that fits its room stays on one line where the plan puts it, whatever is drawn there', () => {
    const drawn = [{ x: 514, y: 294, w: 60, h: 60 }];
    expect(placeRoomName({ ...kitchen, text: 'Kitchen', drawn })).toEqual({ lines: ['Kitchen'], y: 294, scale: 1 });
  });

  test('the longest name wraps whole inside its own room', () => {
    const spot = placeRoomName({ ...kitchen, text: STRESS_ROOM.label, drawn: [] });
    expect(spot.lines.join(' ')).toBe(STRESS_ROOM.label);
    expect(spot.lines.length).toBeGreaterThan(1);
    const { left, right, top, bottom } = box(spot, 514);
    expect(left).toBeGreaterThanOrEqual(374 + ROOM_NAME_CLEAR);
    expect(right).toBeLessThanOrEqual(654 - ROOM_NAME_CLEAR);
    expect(top).toBeGreaterThanOrEqual(134);
    expect(bottom).toBeLessThanOrEqual(454);
  });

  test('a wrapped name moves off what is drawn in its room', () => {
    const mark = { x: 514, y: 294, w: 60, h: 60 };
    const { top, bottom } = box(placeRoomName({ ...kitchen, text: STRESS_ROOM.label, drawn: [mark] }), 514);
    expect(top >= 324 || bottom <= 264).toBe(true);
  });

  test('it keeps the stylesheet’s type while that is clear, and steps down once when only that is', () => {
    const wall = (gap: number) => [
      { x: 514, y: 200, w: 280, h: 132 },
      { x: 514, y: 266 + gap + 100, w: 280, h: 200 },
    ];
    const place = (gap: number) => placeRoomName({ ...kitchen, text: STRESS_ROOM.label, drawn: wall(gap) });
    expect(place(100).scale).toBe(1);
    const small = place(64);
    expect(small.scale).toBe(.85);
    const { top, bottom } = box(small, 514);
    expect(top).toBeGreaterThanOrEqual(266);
    expect(bottom).toBeLessThanOrEqual(330);
  });

  test('the longest name stays inside every room of the plan, and a cut one ends in an ellipsis', () => {
    for (const room of ROOMS) {
      const outline = roomOutline(room.id);
      const at = { x: room.cx * MAP_PLAN.canvas.width / 100, y: room.cy * MAP_PLAN.canvas.height / 100 };
      const spot = placeRoomName({ text: STRESS_ROOM.label, at, outline, size, measure, drawn: [] });
      const { left, right, top, bottom } = box(spot, at.x);
      const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
      const inside = left >= Math.min(...xs) && right <= Math.max(...xs) && top >= Math.min(...ys) && bottom <= Math.max(...ys);
      expect(`${room.id} ${inside}`).toBe(`${room.id} true`);
      if (spot.lines.join(' ') !== STRESS_ROOM.label) expect(spot.lines.at(-1)).toEndWith('…');
    }
  });

  test('a name that is whole only in the smaller type is not cut', () => {
    expect(placeRoomName({ ...kitchen, text: 'Conservatory Observatories', measure: (line) => [...line].length * 21, drawn: [] }))
      .toMatchObject({ lines: ['Conservatory', 'Observatories'], scale: .85 });
  });

  test('one word wider than the room is cut with an ellipsis', () => {
    expect(wrapName('The Conservatory Wing', 150, 4, measure)).toEqual(['The', 'Conservat…']);
    expect(wrapName('The Great Kitchen', 150, 1, measure)).toEqual(['The Great…']);
  });

  test('a room the plan does not draw keeps its name as it was', () => {
    expect(placeRoomName({ ...kitchen, outline: roomOutline('attic'), text: STRESS_ROOM.label, drawn: [] }))
      .toEqual({ lines: [STRESS_ROOM.label], y: 294, scale: 1 });
  });
});

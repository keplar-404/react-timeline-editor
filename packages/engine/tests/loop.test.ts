import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { TimelineEngine } from '../src/core/engine';

const originalRaf = globalThis.requestAnimationFrame;
const originalCancel = globalThis.cancelAnimationFrame;

let frames = new Map<number, FrameRequestCallback>();
let nextId = 1;
let now = 0;

beforeEach(() => {
  frames = new Map();
  nextId = 1;
  now = 0;
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(nextId, callback);
    return nextId++;
  };
  globalThis.cancelAnimationFrame = (id) => {
    frames.delete(id);
  };
});

afterAll(() => {
  globalThis.requestAnimationFrame = originalRaf;
  globalThis.cancelAnimationFrame = originalCancel;
});

/** Run up to `seconds` of playback at 50 frames per second */
function advance(seconds: number) {
  for (let i = 0; i < seconds * 50 && frames.size > 0; i++) {
    now += 20;
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((callback) => callback(now));
  }
}

/** One clip from 0s to 3s, looped the same way `useTimelinePlayer` does it */
function createLoopingEngine(loop: { enabled: boolean; start: number; end: number }) {
  const engine = new TimelineEngine();
  const calls: string[] = [];
  const stats = { loops: 0, ended: 0 };

  engine.effects = {
    clip: {
      id: 'clip',
      source: {
        enter: () => calls.push('enter'),
        leave: () => calls.push('leave'),
      },
    },
  };
  engine.data = [{ id: 'row', actions: [{ id: 'a', start: 0, end: 3, effectId: 'clip' }] }];
  engine.on('setTimeByTick', ({ time }) => {
    if (loop.enabled && time >= loop.end) {
      stats.loops++;
      engine.setTime(loop.start);
    }
  });
  engine.on('ended', () => {
    stats.ended++;
  });

  return { engine, calls, stats };
}

describe('looping with autoEnd', () => {
  test.each([2, 3, 4])('keeps looping when the loop ends at %is and the clip ends at 3s', (end) => {
    const loop = { enabled: true, start: 1, end };
    const { engine, stats } = createLoopingEngine(loop);

    engine.setTime(loop.start);
    engine.play({ autoEnd: () => !loop.enabled });
    advance(20);

    expect(engine.isPlaying).toBe(true);
    expect(stats.ended).toBe(0);
    expect(stats.loops).toBeGreaterThanOrEqual(6);
  });

  test('does not leave and re-enter a clip that is active at the loop start', () => {
    const loop = { enabled: true, start: 1, end: 3 };
    const { engine, calls, stats } = createLoopingEngine(loop);

    engine.setTime(loop.start);
    engine.play({ autoEnd: () => !loop.enabled });
    while (stats.loops === 0 && frames.size > 0) advance(0.02);

    // Only the frame that reaches the loop end matters here
    const afterLoop = calls.length;
    advance(0.5);
    expect(calls.slice(afterLoop)).toEqual([]);
    expect(calls.at(-1)).toBe('enter');
  });

  test('ends after the last clip once the loop is turned off during playback', () => {
    const loop = { enabled: true, start: 1, end: 4 };
    const { engine, stats } = createLoopingEngine(loop);

    engine.setTime(loop.start);
    engine.play({ autoEnd: () => !loop.enabled });
    advance(7);
    loop.enabled = false;
    advance(5);

    expect(engine.isPlaying).toBe(false);
    expect(stats.ended).toBe(1);
  });
});

describe('seeking from a tick listener', () => {
  test('does not end early when the listener seeks back at the last clip end', () => {
    const { engine, stats } = createLoopingEngine({ enabled: true, start: 1, end: 3.01 });

    engine.setTime(2.9);
    // Reach the loop end in the same frame that passes the clip end
    engine.setPlayRate(10);
    engine.play({ autoEnd: true });
    advance(0.04);

    expect(stats.loops).toBe(1);
    expect(engine.isPlaying).toBe(true);
  });
});

describe('playback without a loop', () => {
  test('autoEnd: true ends once after the last clip', () => {
    const { engine, stats } = createLoopingEngine({ enabled: false, start: 0, end: 0 });
    engine.play({ autoEnd: true });
    advance(5);
    expect(engine.isPlaying).toBe(false);
    expect(stats.ended).toBe(1);
  });

  test('toTime stops at exactly that time', () => {
    const { engine, stats } = createLoopingEngine({ enabled: false, start: 0, end: 0 });
    engine.play({ toTime: 1.5 });
    advance(5);
    expect(engine.getTime()).toBe(1.5);
    expect(stats.ended).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import { AbleState, combineF, combineP, combineRecordF, combineStates, Fetchable, Progressable } from '../src/index.js';

describe('Fetchable', () => {
  it('reports its state and data', () => {
    const f = Fetchable.success(3);
    expect(f.success).toBe(true);
    expect(f.data).toBe(3);
    expect(Fetchable.busy<number>().dataOrNull).toBeNull();
    expect(() => Fetchable.busy<number>().data).toThrow(/only available on success/);
  });

  it('treats error(undefined) as an error', () => {
    const f = Fetchable.error(undefined);
    expect(f.hasError).toBe(true);
    expect(f.error).toBeUndefined();
  });

  it('keeps data while refreshing and on error', () => {
    const loaded = Fetchable.success([1, 2]);
    const refreshing = loaded.toRefreshing();
    expect(refreshing.busy).toBe(true);
    expect(refreshing.refreshing).toBe(true);
    expect(refreshing.latestData).toEqual([1, 2]);
    const failed = Fetchable.error<number[]>('boom').keepingDataOf(refreshing);
    expect(failed.hasError).toBe(true);
    expect(failed.latestData).toEqual([1, 2]);
    expect(Fetchable.success([3]).keepingDataOf(loaded).data).toEqual([3]);
  });

  it('keeps a kept undefined apart from nothing kept', () => {
    const kept = Fetchable.success<number | undefined>(undefined).toRefreshing();
    expect(kept.hasLatestData).toBe(true);
    expect(Fetchable.busy().hasLatestData).toBe(false);
  });

  it('compares structurally', () => {
    expect(Fetchable.success(1).equals(Fetchable.success(1))).toBe(true);
    expect(Fetchable.success(1).equals(Fetchable.success(2))).toBe(false);
    expect(Fetchable.busy().equals(Fetchable.success(1).toRefreshing())).toBe(false);
    expect(Fetchable.success([1, 'a']).equals(Fetchable.success([1, 'a']))).toBe(true);
  });

  it('is immutable', () => {
    const f = Fetchable.success(1) as unknown as Record<string, unknown>;
    expect(() => {
      f.extra = 1;
    }).toThrow();
  });

  it('handles every state with when', () => {
    const label = (f: Fetchable<number>) =>
      f.when({ idle: () => 'idle', busy: () => 'busy', success: (d) => `ok ${d}`, error: () => 'error' });
    expect([Fetchable.idle<number>(), Fetchable.busy<number>(), Fetchable.success(1), Fetchable.error<number>(1)].map(label)).toEqual([
      'idle',
      'busy',
      'ok 1',
      'error',
    ]);
    expect(Fetchable.busy<number>().maybeWhen({ orElse: () => 'else', success: () => 'ok' })).toBe('else');
  });

  it('maps success and kept data', () => {
    expect(Fetchable.success(2).mapSuccess((d) => d * 2).data).toBe(4);
    expect(Fetchable.success(2).toRefreshing().mapSuccess((d) => d * 2).latestData).toBe(4);
    expect(Fetchable.error<number>('x').mapSuccess((d) => d * 2).error).toBe('x');
  });

  it('serializes errors without their stack', () => {
    const json = JSON.stringify(Fetchable.error(new Error('nope')));
    expect(json).toBe('{"state":"error","error":"Error: nope"}');
  });
});

describe('Progressable', () => {
  it('clamps progress and rejects NaN', () => {
    expect(Progressable.busy(1.5).progress).toBe(1);
    expect(Progressable.busy(-1).progress).toBe(0);
    expect(() => Progressable.busy(Number.NaN)).toThrow(RangeError);
  });

  it('converts to and from Fetchable', () => {
    expect(Progressable.success().asFetchable(5).data).toBe(5);
    expect(Fetchable.error('e').asProgressable().error).toBe('e');
  });

  it('compares structurally', () => {
    expect(Progressable.busy(0.5).equals(Progressable.busy(0.5))).toBe(true);
    expect(Progressable.busy(0.5).equals(Progressable.busy())).toBe(false);
  });
});

describe('combining', () => {
  it('uses error > idle > busy > success', () => {
    expect(combineStates(AbleState.busy, AbleState.error, AbleState.idle)).toBe(AbleState.error);
    expect(combineStates(AbleState.busy, AbleState.idle)).toBe(AbleState.idle);
    expect(combineStates(AbleState.busy, AbleState.success)).toBe(AbleState.busy);
    expect(combineStates()).toBe(AbleState.success);
  });

  it('combines Fetchables into a typed tuple', () => {
    const c = combineF(Fetchable.success(1), Fetchable.success('a'));
    const [n, s]: [number, string] = c.data;
    expect([n, s]).toEqual([1, 'a']);
  });

  it('reports the first input that failed, even an undefined error', () => {
    const c = combineF(Fetchable.busy(), Fetchable.error(undefined), Fetchable.error('second'));
    expect(c.hasError).toBe(true);
    expect(c.error).toBeUndefined();
  });

  it('combines records', () => {
    const c = combineRecordF({ a: Fetchable.success(1), b: Fetchable.success(true) });
    expect(c.data).toEqual({ a: 1, b: true });
  });

  it('averages progress when every busy input reports it', () => {
    expect(combineP(Progressable.busy(0.5), Progressable.success()).progress).toBe(0.75);
    expect(combineP(Progressable.busy(0.5), Progressable.busy()).progress).toBeNull();
  });
});

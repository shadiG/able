import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ableStateProblems, combineStates, Fetchable, Progressable, type AbleState } from '../src/index.js';

const load = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../../../spec/conformance/${name}`, import.meta.url), 'utf8')) as T;

type FetchableJson = { state: AbleState; data?: unknown; kept?: unknown };

function toFetchable(json: FetchableJson): Fetchable<unknown> {
  const base =
    json.state === 'success'
      ? Fetchable.success(json.data)
      : json.state === 'busy'
        ? Fetchable.busy<unknown>()
        : json.state === 'error'
          ? Fetchable.error<unknown>('error')
          : Fetchable.idle<unknown>();
  return 'kept' in json ? base.keepingDataOf(Fetchable.success(json.kept)) : base;
}

describe('spec conformance', () => {
  it.each(load<{ cases: { inputs: AbleState[]; expected: AbleState }[] }>('combine.json').cases)('combines $inputs to $expected', (c) => {
    expect(combineStates(...c.inputs)).toBe(c.expected);
  });

  it.each(load<{ cases: { value: FetchableJson; previous: FetchableJson; result: FetchableJson }[] }>('kept-data.json').cases)(
    'keepingDataOf %#',
    (c) => {
      const result = toFetchable(c.value).keepingDataOf(toFetchable(c.previous));
      expect(result.state).toBe(c.result.state);
      if ('data' in c.result) expect(result.data).toBe(c.result.data);
      if ('kept' in c.result) expect(result.latestData).toBe(c.result.kept);
      if (!('data' in c.result) && !('kept' in c.result)) expect(result.hasLatestData).toBe(false);
    },
  );

  it.each(load<{ cases: { fields: { name: string; kind: string }[]; valid: boolean }[] }>('state-rule.json').cases)(
    'state rule %#',
    (c) => {
      const state: Record<string, unknown> = {};
      for (const f of c.fields) {
        if (f.kind === 'getter') Object.defineProperty(state, f.name, { get: () => Fetchable.idle(), enumerable: true });
        else state[f.name] = f.kind === 'fetchable' ? Fetchable.idle() : f.kind === 'progressable' ? Progressable.idle() : 1;
      }
      expect(ableStateProblems(state).length === 0).toBe(c.valid);
    },
  );
});

import { describe, expect, it } from 'vitest';
import { observeUsage, normalizeUsage } from './usage.js';

describe('pi usage normalization', () => {
  const valid = { input: 11, output: 5, cacheRead: 7, cacheWrite: 3, totalTokens: 26 };

  it('includes cache counters once and does not double-count reasoning', () => {
    expect(normalizeUsage({ ...valid, reasoning: 4 })).toEqual({
      inputTokens: 21, outputTokens: 5, totalTokens: 26, cacheReadTokens: 7, cacheWriteTokens: 3, complete: true,
    });
  });

  it('does not mistake missing/default/output-only usage for zero cost', () => {
    expect(normalizeUsage(undefined)).toBeNull();
    const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
    expect(normalizeUsage(zero)).toBeNull();
    expect(normalizeUsage({ ...zero, output: 2, totalTokens: 2 })).toMatchObject({outputTokens:2,complete:false});
    expect(normalizeUsage({ ...zero, input: 8, totalTokens: 8 })).toMatchObject({inputTokens:8,complete:false});
    expect(normalizeUsage(zero, {input:true, output:true})).toMatchObject({
      inputTokens: 0, outputTokens: 0, totalTokens: 0, complete:true,
    });
  });

  it('rejects corrupt, unsafe and inconsistent counters rather than persisting misleading usage', () => {
    expect(normalizeUsage({ ...valid, input: -1 })).toBeNull();
    expect(normalizeUsage({ ...valid, output: NaN })).toBeNull();
    expect(normalizeUsage({ ...valid, cacheRead: '7' })).toBeNull();
    expect(normalizeUsage({ ...valid, totalTokens: 16 })).toBeNull();
    expect(normalizeUsage({ ...valid, input: Number.MAX_SAFE_INTEGER })).toBeNull();
    expect(normalizeUsage({ ...valid, output: 1.5 })).toBeNull();
  });

  it('tracks explicit counters on each side across provider events', () => {
    const report={input:false,output:false};
    observeUsage(report,null);
    observeUsage(report,{usage:{prompt_tokens:-1,completion_tokens:0.5}});
    expect(report).toEqual({input:false,output:false});
    observeUsage(report,{message:{usage:{input_tokens:0}}});
    expect(report).toEqual({input:true,output:false});
    observeUsage(report,{usage:{output_tokens:0}});
    expect(report).toEqual({input:true,output:true});
    for(const event of [
      {response:{usage:{input_tokens:0,output_tokens:0}}},
      {choices:[{usage:{prompt_tokens:0,completion_tokens:0}}]},
      {metadata:{usage:{inputTokens:0,outputTokens:0}}},
      {usageMetadata:{promptTokenCount:0,candidatesTokenCount:0}},
    ]){
      const seen={input:false,output:false};
      observeUsage(seen,event);
      expect(seen).toEqual({input:true,output:true});
    }
  });
});

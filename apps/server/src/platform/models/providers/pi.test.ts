import type { Models } from '@earendil-works/pi-ai';
import { builtinModels } from '@earendil-works/pi-ai/providers/all';
import { expect, it } from 'vitest';
import type { Message, ModelRequest } from '../../agent/model.js';
import { checkAgentPayload } from './options.js';
import { requestPi } from './pi.js';

const registry = builtinModels();
function prompt(system: string, reply: string): ModelRequest {
  const messages: Message[] = [
    { role: 'system', content: system, timestamp: 0 },
    { role: 'user', content: 'first', timestamp: 0 },
    { role: 'assistant', content: [{ type: 'text', text: reply }], stopReason: 'stop', timestamp: 0 },
    { role: 'user', content: 'next', timestamp: 0 },
  ];
  return { messages, preservePrefix: messages.length, tools: [], maxRetries: 0, options: { maxOutputTokens: 128 },
    signal: new AbortController().signal, phase: 'initial', onPartial() {} };
}

it.each([
  ['anthropic', 'claude-sonnet-4-6'],
  ['google', 'gemini-2.5-pro'],
  ['mistral', 'mistral-large-latest'],
  ['openai', 'gpt-4.1'],
])('checks %s messages after Pi serialization and before network I/O', async (provider, id) => {
  const model = registry.getModel(provider, id)!;
  const window = model.contextWindow;
  let passed = 0;
  const adapter: Pick<Models, 'streamSimple'> = {
    streamSimple(bound, context, options) {
      return registry.streamSimple(bound, context, { ...options,
        async onPayload(payload, selected) {
          await options!.onPayload!(payload, selected);
          passed++;
          throw Error('TEST_END_BEFORE_SEND');
        },
      });
    },
  };
  const inspect = (request: ModelRequest) => requestPi(adapter, model, 'sk-test', undefined, request);
  await inspect(prompt('  system ', '  reply\n'));
  expect(passed).toBe(1);
  const invalid = provider === 'openai' ? prompt('', 'reply') : prompt('system', ' ');
  await expect(inspect(invalid)).resolves.toMatchObject({ errorCode: 'MODEL_CAPABILITY_UNSUPPORTED' });
  expect(passed).toBe(1);
  expect(model.contextWindow).toBe(window);
});

it('rejects missing, altered, unrelated and unsupported output parameters', () => {
  const options = { maxOutputTokens: 8, thinkingLevel: 'off' as const };
  for (const payload of [{}, {max_output_tokens: 7}, {max_output_tokens: 16}, {max_tokens: 8}, {config:{maxOutputTokens:8}}]) {
    expect(() => checkAgentPayload('openai-responses', payload, options)).toThrow('MODEL_CAPABILITY_UNSUPPORTED');
  }
  expect(() => checkAgentPayload('unknown', {max_tokens: 8}, options)).toThrow('MODEL_CAPABILITY_UNSUPPORTED');
  expect(() => checkAgentPayload('openai-completions', {max_completion_tokens:8, max_tokens:16}, options))
    .toThrow('MODEL_CAPABILITY_UNSUPPORTED');
});

it.each([
  [{ prompt_tokens: 11 }, { inputTokens: 11, outputTokens: 0, totalTokens: 11, complete: false }],
  [{ completion_tokens: 7 }, { inputTokens: 0, outputTokens: 7, totalTokens: 7, complete: false }],
  [{ prompt_tokens: 11, completion_tokens: 0 }, { inputTokens: 11, outputTokens: 0, totalTokens: 11, complete: true }],
])('retains the reported part of a real Pi stream with usage %j', async (usage, expected) => {
  const model = registry.getModel('groq', 'llama-3.1-8b-instant')!;
  const chunk = { id: 'r', object: 'chat.completion.chunk', model: model.id, created: 1,
    choices: [{index: 0, delta: {role:'assistant', content: 'ok'}, finish_reason: 'stop'}], usage };
  const adapter: Pick<Models, 'streamSimple'> = {
    streamSimple(bound, context, options) {
      return registry.streamSimple(bound, context, { ...options,
        fetch: async () => new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } }),
      });
    },
  };
  const result = await requestPi(adapter, model, 'sk-test', undefined, prompt('system', 'answer'));
  expect(result.usage).toMatchObject(expected);
});

import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import type { Api, Model } from '@earendil-works/pi-ai';
import type { ModelThinkingLevel as AgentThinkingLevel } from '../catalog.js';
type Options = { maxOutputTokens: number; temperature?: number; thinkingLevel?: AgentThinkingLevel };
import { AppError } from '../errors.js';

const samplingApis = new Set([
  'openai-completions',
  'openai-responses',
  'azure-openai-responses',
  'anthropic-messages',
  'google-generative-ai',
  'google-vertex',
  'bedrock-converse-stream',
  'mistral-conversations',
]);

export function effectiveAgentOptions(
  model: Model<Api>,
  options: Options,
): Options & { thinkingLevel: AgentThinkingLevel } {
  const levels = getSupportedThinkingLevels(model);
  const thinkingLevel = options.thinkingLevel ?? levels[0];
  if (!thinkingLevel || !levels.includes(thinkingLevel)) throw new AppError('MODEL_CAPABILITY_UNSUPPORTED');
  if (options.maxOutputTokens > model.maxTokens)
    throw new AppError('INVALID_REQUEST', 'maxOutputTokens ≤ ' + model.maxTokens);

  const { temperature } = options;
  if (temperature !== undefined) {
    if (!samplingApis.has(model.api)) throw new AppError('MODEL_CAPABILITY_UNSUPPORTED');
    if (
      model.api === 'anthropic-messages' &&
      (thinkingLevel !== 'off' ||
        temperature > 1 ||
        (model as Model<'anthropic-messages'>).compat?.supportsTemperature === false)
    )
      throw new AppError('MODEL_CAPABILITY_UNSUPPORTED');
  }
  return {
    maxOutputTokens: options.maxOutputTokens,
    thinkingLevel,
    ...(temperature === undefined ? {} : { temperature }),
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

function samplingParams(api: string, body: ReturnType<typeof record>): [ReturnType<typeof record>, string] {
  switch (api) {
    case 'google-generative-ai':
    case 'google-vertex': return [record(body?.config), 'maxOutputTokens'];
    case 'bedrock-converse-stream': return [record(body?.inferenceConfig), 'maxTokens'];
    case 'pi-messages': return [record(body?.options), 'maxTokens'];
    case 'mistral-conversations': return [body, 'maxTokens'];
    case 'openai-completions':
      if (body?.max_completion_tokens !== undefined) {
        if (body.max_tokens !== undefined) throw new AppError('MODEL_CAPABILITY_UNSUPPORTED');
        return [body, 'max_completion_tokens'];
      }
      return [body, 'max_tokens'];
    case 'anthropic-messages': return [body, 'max_tokens'];
    case 'openai-responses':
    case 'azure-openai-responses': return [body, 'max_output_tokens'];
    default: throw new AppError('MODEL_CAPABILITY_UNSUPPORTED');
  }
}

/** Reject unsupported ceilings, adapter floors and missing or ignored sampling parameters. */
export function checkAgentPayload(
  api: string,
  payload: unknown,
  options: Options & { thinkingLevel: AgentThinkingLevel },
) {
  const [params, key] = samplingParams(api, record(payload));
  if (
    params?.[key] !== options.maxOutputTokens ||
    (options.temperature !== undefined && params?.temperature !== options.temperature)
  ) {
    throw new AppError('MODEL_CAPABILITY_UNSUPPORTED');
  }
}

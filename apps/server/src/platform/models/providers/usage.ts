function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}
function tokens(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

type Report = { input: boolean; output: boolean };

/** Pi initializes missing counters to zero. Track evidence for each side across stream events. */
export function observeUsage(report: Report, event: unknown) {
  const value = record(event);
  if (!value || report.input && report.output) return;
  const choice = Array.isArray(value.choices) ? record(value.choices[0]) : undefined;
  const usage = record(value.usage) ?? record(record(value.message)?.usage)
    ?? record(record(value.response)?.usage) ?? record(value.usageMetadata)
    ?? record(record(value.metadata)?.usage) ?? record(choice?.usage);
  if (!usage) return;
  report.input ||= ['prompt_tokens', 'input_tokens', 'promptTokenCount', 'inputTokens'].some(key => tokens(usage[key]));
  report.output ||= ['completion_tokens', 'output_tokens', 'candidatesTokenCount', 'outputTokens'].some(key => tokens(usage[key]));
}

/** Cached input is part of total input; reasoning is already included in output. */
export function normalizeUsage(usage: unknown, report?: Report) {
  const value = record(usage);
  if (!value) return null;
  const { input, output, cacheRead, cacheWrite, totalTokens } = value;
  if (!tokens(input) || !tokens(output) || !tokens(cacheRead) || !tokens(cacheWrite) || !tokens(totalTokens)) return null;
  const inputTokens = input + cacheRead + cacheWrite;
  const expectedTotal = inputTokens + output;
  if (!tokens(inputTokens) || !tokens(expectedTotal) || totalTokens !== expectedTotal) return null;
  const hasInput = inputTokens > 0 || !!report?.input;
  const hasOutput = output > 0 || !!report?.output;
  if (!hasInput && !hasOutput) return null;
  return { inputTokens, outputTokens: output, totalTokens, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite,
    complete: hasInput && hasOutput };
}

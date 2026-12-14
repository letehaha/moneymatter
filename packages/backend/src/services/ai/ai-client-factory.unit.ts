import { AI_NATIVE_PROVIDERS, AI_PROVIDER } from '@bt/shared/types';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LanguageModel } from 'ai';

const mockGuardedFetch = jest.fn<typeof fetch>();

jest.mock('@common/utils/url-guard', () => ({
  createGuardedFetch: () => mockGuardedFetch,
}));

import { createProviderModel } from './ai-client-factory';

type LanguageModelV3 = Extract<LanguageModel, { specificationVersion: 'v3' }>;

function makeOkChatResponse() {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-1',
      object: 'chat.completion',
      created: 0,
      model: 'gemma4',
      choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('createProviderModel', () => {
  beforeEach(() => {
    mockGuardedFetch.mockReset();
    mockGuardedFetch.mockResolvedValue(makeOkChatResponse());
  });

  it.each(AI_NATIVE_PROVIDERS)('refuses to build a %s client without a key', (provider) => {
    expect(() => createProviderModel({ provider, model: 'x', apiKey: '' })).toThrow();
  });

  it('omits reasoning_effort on custom connections when unset', async () => {
    const model = createProviderModel({
      provider: AI_PROVIDER.custom,
      model: 'gemma4',
      apiKey: null,
      baseUrl: 'http://ollama.local/v1',
    }) as LanguageModelV3;

    await model.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    });

    expect(mockGuardedFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(mockGuardedFetch.mock.calls[0]?.[1]?.body));
    expect(body).not.toHaveProperty('reasoning_effort');
  });

  it.each(['none', 'low', 'medium', 'high'] as const)(
    'sends reasoning_effort=%s on custom connections when configured',
    async (reasoningEffort) => {
      const model = createProviderModel({
        provider: AI_PROVIDER.custom,
        model: 'gemma4',
        apiKey: null,
        baseUrl: 'http://ollama.local/v1',
        reasoningEffort,
      }) as LanguageModelV3;

      await model.doGenerate({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
      });

      expect(mockGuardedFetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(String(mockGuardedFetch.mock.calls[0]?.[1]?.body));
      expect(body.reasoning_effort).toBe(reasoningEffort);
    },
  );
});

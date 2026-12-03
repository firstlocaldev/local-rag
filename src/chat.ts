import { RagError } from './errors';
import { checkServerOptions, postJson, type ServerOptions } from './http';
import type { ChatModel } from './types';

export function openAICompatibleChat(options: ServerOptions): ChatModel {
  const baseUrl = checkServerOptions(options);
  return {
    async complete(messages) {
      // Temperature 0: the answer should follow the documents, not be creative.
      const json = await postJson(baseUrl, '/chat/completions', { model: options.model, messages, temperature: 0 }, options);
      const choices = (json as { choices?: unknown } | null)?.choices;
      if (!Array.isArray(choices) || choices.length === 0) throw new RagError('Chat server returned no choices.');
      const content = (choices[0] as { message?: { content?: unknown } } | null)?.message?.content;
      return typeof content === 'string' ? content : '';
    },
  };
}

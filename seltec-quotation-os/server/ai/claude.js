// Claude API 호출 (구조화 JSON 응답). API 키는 환경설정(암호화 저장) 또는 ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';
import { anthropicKey, getSetting } from '../settings.js';

let fetchOverride; // 테스트용
export function setAnthropicFetch(fn) {
  fetchOverride = fn;
}

export function claudeAvailable() {
  return Boolean(getSetting('ai').enabled && anthropicKey());
}

export class AiError extends Error {}

/**
 * @param {string} system 시스템 프롬프트
 * @param {string} prompt 사용자 메시지(업무 데이터 포함)
 * @param {object} schema JSON Schema (structured outputs)
 */
export async function askClaude({ system, prompt, schema }) {
  const cfg = getSetting('ai');
  const client = new Anthropic({ apiKey: anthropicKey(), ...(fetchOverride ? { fetch: fetchOverride } : {}), timeout: 120_000, maxRetries: 2 });
  let response;
  try {
    response = await client.beta.messages.create({
      model: cfg.model || 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: cfg.effort || 'medium', format: { type: 'json_schema', schema } },
      system,
      messages: [{ role: 'user', content: prompt }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new AiError('Claude API 키가 올바르지 않습니다. 환경설정 > AI 지원에서 키를 확인하세요.');
    if (e instanceof Anthropic.RateLimitError) throw new AiError('Claude API 사용량 한도에 도달했습니다. 잠시 후 다시 시도하세요.');
    if (e instanceof Anthropic.APIConnectionError) throw new AiError('Claude API 서버에 연결할 수 없습니다. 인터넷 연결 또는 방화벽(api.anthropic.com)을 확인하세요.');
    if (e instanceof Anthropic.APIError) throw new AiError(`Claude API 오류 (${e.status}): ${e.message}`);
    throw e;
  }
  if (response.stop_reason === 'refusal') throw new AiError('AI가 이 요청에 대한 응답을 거절했습니다. 내용을 수정해 다시 시도하세요.');
  if (response.stop_reason === 'max_tokens') throw new AiError('AI 응답이 너무 길어 중단되었습니다. 입력 내용을 줄여 다시 시도하세요.');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try {
    return { result: JSON.parse(text), model: response.model, usage: response.usage };
  } catch {
    throw new AiError('AI 응답을 해석할 수 없습니다.');
  }
}

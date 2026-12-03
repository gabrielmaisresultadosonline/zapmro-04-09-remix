import { describe, expect, it } from 'bun:test';
import { getAiResponseTiming } from './ai-response-timing.ts';
import { mergeNumberSettings } from './number-settings.ts';

describe('AI reply timing rules', () => {
  it('waits 15 seconds for the first message by default', () => {
    expect(getAiResponseTiming({}).initialSeconds).toBe(15);
  });
  it('renews the default silence window to 20 seconds for every new message', () => {
    expect(getAiResponseTiming({}).renewalSeconds).toBe(20);
  });
  it('uses the chosen seconds for both the first message and renewals', () => {
    expect(getAiResponseTiming({ ai_response_delay_mode: 'custom', ai_response_delay_seconds: 45 })).toEqual({ initialSeconds: 45, renewalSeconds: 45 });
  });
  it('supports a configured two-minute wait', () => {
    expect(getAiResponseTiming({ ai_response_delay_mode: 'custom', ai_response_delay_seconds: 120 })).toEqual({ initialSeconds: 120, renewalSeconds: 120 });
  });
  it('restoring default ignores the old custom duration', () => {
    expect(getAiResponseTiming({ ai_response_delay_mode: 'default', ai_response_delay_seconds: 120 })).toEqual({ initialSeconds: 15, renewalSeconds: 20 });
  });
  it('keeps each number independent even in the same registration', () => {
    const base = { ai_response_delay_mode: 'custom', ai_response_delay_seconds: 120 };
    expect(getAiResponseTiming(mergeNumberSettings(base, { ai_response_delay_mode: 'default' })).initialSeconds).toBe(15);
    expect(getAiResponseTiming(mergeNumberSettings(base, { ai_response_delay_seconds: 60 })).initialSeconds).toBe(60);
    expect(base.ai_response_delay_seconds).toBe(120);
  });
  it('rejects invalid, fractional and unbounded durations', () => {
    for (const seconds of [0, -5, 0.5, 86401, Infinity, 'bad']) {
      expect(getAiResponseTiming({ ai_response_delay_mode: 'custom', ai_response_delay_seconds: seconds })).toEqual({ initialSeconds: 15, renewalSeconds: 20 });
    }
  });
});
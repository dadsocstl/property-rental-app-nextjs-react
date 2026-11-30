import assert from 'node:assert/strict';
import test from 'node:test';
import { answerPublicFaq } from '../lib/assistant/public-faq.js';

test('gas emergency matches the safety FAQ', () => {
  const result = answerPublicFaq('I smell gas in the kitchen');
  assert.equal(result.matched, true);
  assert.equal(result.id, 'emergencies');
  assert.match(result.answer, /911/);
});

test('unknown questions do not invent an answer', () => {
  const result = answerPublicFaq('What is the capital of France?');
  assert.equal(result.matched, false);
  assert.match(result.answer, /Sign in/i);
});

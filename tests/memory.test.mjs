import assert from 'node:assert/strict';
import test from 'node:test';
import { examples, familyText, recall } from '../app/memory.mjs';

test('a question can find the departure memory and the returned quote is verbatim', () => {
  const answer = recall('我为什么离开家乡？', examples);
  assert.equal(answer.id, 'demo-train');
  assert.ok(examples[0].body.includes(answer.text));
  assert.match(answer.text, /我想出去看看/);
});

test('a missing topic yields no invented answer', () => {
  assert.equal(recall('我最喜欢哪支球队？', examples), null);
  assert.equal(recall('为什么？', examples), null);
});

test('latest correction for a specific question takes precedence over older recollections', () => {
  const records = structuredClone(examples);
  const q = '我为什么离开家乡？';
  records[0].revisions.push({ question: q, text: '第一版补充', at: '2026-01-05' },
    { question: q, text: '最新说法', at: '2026-01-06' });
  assert.equal(recall('我为何离乡', records).text, '最新说法');
  assert.equal(records[0].body, examples[0].body);
});

test('family export includes only permitted entries and their revisions', () => {
  assert.equal(familyText(examples), '');
  const records = structuredClone(examples);
  records[1].share = true;
  records[1].revisions.push({ text: '她听的是越剧。', at: '2026-01-06' });
  const text = familyText(records);
  assert.ok(text.includes('越剧'));
  assert.ok(text.includes(records[1].body));
  assert.ok(!text.includes(records[0].title));
});

'use strict';
/* Stream view (P3-GAME-07, #131): the status banner someone who swipes in reads first (decision 012)
   and the larger map labels. The real game runs headless. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBiosphere } = require('./load-headless.cjs');

const { run } = loadBiosphere({ seed: 'gametime-stream-test' });
const steps = (n) => run(`for(let i=0;i<${n};i++)simStep()`);

test('the banner says the year, how many kingdoms, war or peace, and the largest kingdom', () => {
  steps(run('YEAR') * 4);
  const l = run('STREAM.lines()');
  const live = run('tribes.filter(t=>t.alive&&t.pop>0).length');
  const wars = run('wars.length');
  assert.match(l.main, new RegExp(`^Year ${run('year()')} · ${live} kingdoms? · `));
  assert.match(l.main, wars ? new RegExp(`${wars} wars?$`) : /at peace$/);
  const top = run('tribes.filter(t=>t.alive&&t.pop>0).sort((a,b)=>b.pop-a.pop)[0].title');
  assert.ok(l.detail.startsWith(`Largest: ${top} (`), l.detail);
  if (wars) assert.match(l.detail, / · War: .+ vs .+$/);
  assert.ok(l.main.length <= 40, `the first line stays short enough for the feed card: "${l.main}"`);
});

test('big news and viewers’ omens make the banner; everyday lines don’t', () => {
  const news = (m) => run(`STREAM.news(${JSON.stringify({ m })})`);
  assert.equal(news('🌾 wren_7 sent harvest to the Realm of Laewen.'), true);
  assert.equal(news('⚡ moss sent lightning to the Horde of Gorzog.'), true);
  assert.equal(news('War broke out between the Horde of Gorzog and the Realm of Laewen.'), true);
  assert.equal(news('The Horde of Gorzog has fallen into ruin.'), true);
  assert.equal(news('Settlers from the Hold of Barbad founded a village.'), false);
  assert.equal(run('STREAM.news(null)'), null);
});

test('map labels and floating texts are about twice as large in the stream view', () => {
  run('STREAM.set(false)');
  const small = run('STREAM.labelPx(2,1)');
  const floatSmall = run('STREAM.floatMinPx(1)');
  run('STREAM.set(true)');
  assert.equal(run('STREAM.on'), true);
  assert.ok(run('STREAM.labelPx(2,1)') >= small * 1.8, 'labels');
  assert.ok(run('STREAM.floatMinPx(1)') >= floatSmall * 2, 'floating texts');
  run('STREAM.set(false)');
  assert.equal(run('STREAM.labelPx(2,1)'), small, 'and back');
});

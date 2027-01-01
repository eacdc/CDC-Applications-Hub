/** Run with: node --test "CDC Agent/markdown.test.js" */
const test = require('node:test');
const assert = require('node:assert/strict');
require('./markdown.js');
const { render } = globalThis.Markdown;

test('an answer cannot put HTML, script or a script link on the page', () => {
  for (const bad of ['<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '`<script>`', '[a](https://x.y/"onclick="alert(1))', '| <b>a</b> |\n|---|\n| <i>b</i> |', '```\n</code><script>\n```', 'https://x.y/"><script>alert(1)</script>']) {
    const html = render(bad);
    assert.ok(!/<(img|script|b|i)\b|href="javascript|"\s*onclick="/i.test(html), html);
  }
});
test('the Markdown the agent writes', () => {
  assert.equal(render('**Free:** 120 *kg*'), '<p><strong>Free:</strong> 120 <em>kg</em></p>');
  assert.equal(render('a\nb\n\nc'), '<p>a<br>b</p><p>c</p>');
  assert.equal(render('## Stock'), '<h3>Stock</h3>');
  assert.equal(render('- a\n  - b\n- c'), '<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>');
  assert.equal(render('1. a\n\n2. b'), '<ol><li>a</li><li>b</li></ol>');
  assert.match(render('| Item | Qty |\n|---|---:|\n| FBB | 1,200 |'), /<th>Qty<\/th>.*<td class="num">1,200<\/td>/);
  assert.equal(render('See https://cdc.test/a_b.'), '<p>See <a href="https://cdc.test/a_b" target="_blank" rel="noopener noreferrer">https://cdc.test/a_b</a>.</p>');
  assert.match(render('[**PO**](https://x.test/?a=1&b=2)'), /href="https:\/\/x\.test\/\?a=1&amp;b=2"/);
  assert.equal(render('5 * 3 * 2 = 30, PO_12_A'), '<p>5 * 3 * 2 = 30, PO_12_A</p>');
});
test('half-written answers never hang', () => {
  const full = '# A\n- a\n   1. b\n      - c\n| x | y |\n|---|---|\n| 1 |\n```\ncode\n```\n**b';
  for (let i = 0; i <= full.length; i++) render(full.slice(0, i));
});

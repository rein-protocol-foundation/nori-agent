import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeReplyMarkdown } from '../packages/reply-presentation/markdown.mjs';
import presentation from '../plugins/rein-reply-presentation/index.mjs';

const hooks = new Map();
presentation.register({ config: { channels: { slack: {}, discord: {}, feishu: {} } }, on(name, callback) { hooks.set(name, callback); } });
const send = (channelId, content) => hooks.get('message_sending')({ content }, { channelId });

for (const channel of ['slack', 'discord', 'feishu', 'lark']) {
  test(channel + ' repairs report layout without changing code, URLs or provider controls', () => {
    const first = '报告：\\n\\n1. **状态**：已完成。\\n2. **来源**：[原文](https://example.org/r)';
    const code = 'Windows `C:\\new` 与 `/\\n\\n/`\n\n```js\nlet s = "**bold**\\n\\n# raw";\n```';
    const input = first + '\\n\\n' + code;
    const result = send(channel, input).content;
    assert.equal(result, first.replaceAll('\\n', '\n').replaceAll('**：', channel === 'slack' ? '**\u2009：' : '**：') + '\n\n' + code);
    assert.equal(send(channel, result), undefined);
    assert.equal(send(channel, 'plain <@synthetic-id>'), undefined);
    assert.equal(send(channel, String.raw`C:\notes\new.txt and \\n\n are literal`), undefined);
    assert.equal(send(channel, '    const regex = /\\n\\n/;').content, '\x60\x60\x60\nconst regex = /\\n\\n/;\n\x60\x60\x60');
    assert.equal(send(channel, JSON.stringify({ content: '**title**\\n\\n' })), undefined);
  });

  test(channel + ' adapts structural Markdown and preserves its meaning', () => {
    const input = [
      '决议', '===', '', '#### 本周', '', '+ [X] See [**the plan**][ref]',
      '  1) next', '', '---', '', '![diagram](https://example.org/map.png)',
      '', '正文[^note]', '', '[^note]: 来源', '', '[ref]: https://example.org/p_(a)',
    ].join('\n');
    const result = send(channel, input).content;
    assert.ok(result.startsWith(channel === 'feishu' || channel === 'lark' ? '**决议**' : '# 决议'));
    assert.ok(result.includes(channel === 'discord' ? '### 本周' : channel === 'slack' ? '#### 本周' : '**本周**'));
    for (const expected of ['- ☑ See [**the plan**](https://example.org/p_%28a%29)',
      '  1. next', '─────', '[diagram](https://example.org/map.png)', '正文〔note〕', '〔note〕 来源']) {
      assert.ok(result.includes(expected), result);
    }
    assert.ok(!result.includes('[ref]:'));
    assert.equal(send(channel, result), undefined);
  });
}

test('passes other channels, escaped author syntax, media-only messages and attachments through', () => {
  assert.equal(send('signal', '### X\\n\\n- [x] item'), undefined);
  assert.equal(send('slack', undefined), undefined);
  assert.equal(send('discord', '\\# literal; ``embedded ` and **stars**``'), undefined);
  assert.equal(send('feishu', '![photo](img_v3_fixture)'), undefined);
  assert.equal(normalizeReplyMarkdown('[][\u0072]\n\n[r]: https://example.org').trim(), '[https://example.org](https://example.org)');
});

test('preserves Markdown inside fenced examples even when the rest of the message needs repair', () => {
  const sample = '~~~~md\n# Example\n- [x] literal\\n\\n\n~~~~';
  const input = '正文\\r\\n\\r\\n' + sample;
  assert.ok(normalizeReplyMarkdown(input).includes('# Example\n- [x] literal\\n\\n'));
});

test('a profile without active target channels registers no global message modifier', () => {
  presentation.register({ config: { channels: { discord: { enabled: false }, telegram: {} } },
    on() { assert.fail('unexpected registration'); } });
});

test('reference images preserve encoded mention literals and escaped brackets', () => {
  const image = '![&lt;@U123&gt; \\[A\\]][diagram]\n\n[diagram]: https://example.org/img.png';
  assert.equal(normalizeReplyMarkdown(image, 'discord').trim(),
    '[&lt;@U123&gt; \\[A\\]](https://example.org/img.png)');
});

test('repairs a wholly serialized code fence and keeps literal escapes inside inline code', () => {
  const source = '例：\\n\\n\x60\x60\x60js\\nlet x = 1;\\n\x60\x60\x60\\n- \x60\\n\x60';
  assert.equal(normalizeReplyMarkdown(source), '例：\n\n\x60\x60\x60js\nlet x = 1;\n\x60\x60\x60\n- \x60\\n\x60');
});

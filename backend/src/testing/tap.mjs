// Node 内置测试框架 TAP 输出解析（--test-reporter=tap）。
// 只依赖稳定的 TAP 行格式，避免耦合内部 reporter API。

export function parseTap(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const results = [];
  const resultRe = /^(not ok|ok)\s+(\d+)\s+-\s+(.*)$/;
  for (let i = 0; i < lines.length; i += 1) {
    const match = resultRe.exec(lines[i]);
    if (!match) continue;
    const [, flag, , rawName] = match;
    const name = rawName.replace(/\s+#\s+\w+$/, '').trim();
    const block = [];
    let j = i + 1;
    while (j < lines.length && !resultRe.test(lines[j])) {
      block.push(lines[j]);
      j += 1;
    }
    const blockText = block.join('\n');
    const durationMatch = /duration_ms:\s*([\d.]+)/.exec(blockText);
    let message = '';
    if (flag === 'not ok') {
      const errIdx = block.findIndex((l) => /^\s+error:\s?/.test(l));
      if (errIdx >= 0) {
        const first = block[errIdx].replace(/^\s+error:\s?/, '').trim();
        const parts = [first];
        for (let k = errIdx + 1; k < block.length; k += 1) {
          const line = block[k];
          if (/^\s{4,}\S/.test(line) && !/^\s{4}(code|failureType|location|stack|type):/.test(line)) {
            parts.push(line.trim());
          } else if (/^\s{2}\S/.test(line)) {
            break;
          }
        }
        message = parts.filter(Boolean).join('\n');
      } else {
        const stackLine = block.find((l) => /AssertionError|Error:/.test(l));
        message = stackLine ? stackLine.trim() : blockText.trim();
      }
    }
    results.push({
      name,
      status: flag === 'ok' ? 'pass' : 'fail',
      duration_ms: durationMatch ? Number(durationMatch[1]) : 0,
      message: message.slice(0, 1500),
    });
  }
  return results;
}

export function summarize(results) {
  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;
  return { total: results.length, passed, failed };
}

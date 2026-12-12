/* 不递归的 JSON.stringify：输出和 JSON.stringify(value) 完全一样（不支持 replacer / space 参数）。
 * Node 24 及更早版本的 JSON.stringify 是递归实现，序列化几千层嵌套的测试数据（比如 deep-overflow-5000）会栈溢出；
 * Node 25 的 V8 改成了不递归的实现，所以只在 CI（Node 24）上出现（HB-015 第一次 CI 运行时发现）。 */
const skip = (v) => v === undefined || typeof v === 'function' || typeof v === 'symbol';

export function toJson(value) {
  const out = [];
  const stack = [{ v: value }];
  while (stack.length) {
    const item = stack.pop();
    if ('s' in item) { out.push(item.s); continue; }
    let v = item.v;
    if (v !== null && typeof v === 'object' && typeof v.toJSON === 'function') v = v.toJSON();
    if (v === null || typeof v !== 'object') { out.push(skip(v) ? (item.inArray ? 'null' : undefined) : JSON.stringify(v)); continue; }
    // 先放后出：倒着压栈
    if (Array.isArray(v)) {
      stack.push({ s: ']' });
      for (let i = v.length - 1; i >= 0; i--) { stack.push({ v: v[i], inArray: true }); if (i) stack.push({ s: ',' }); }
      out.push('[');
    } else {
      const keys = Object.keys(v).filter(k => !skip(v[k]));
      stack.push({ s: '}' });
      for (let i = keys.length - 1; i >= 0; i--) { stack.push({ v: v[keys[i]] }); stack.push({ s: (i ? ',' : '') + JSON.stringify(keys[i]) + ':' }); }
      out.push('{');
    }
  }
  return value === undefined || typeof value === 'function' || typeof value === 'symbol' ? undefined : out.join('');
}

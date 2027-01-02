const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const web = path.join(root, 'web');
const read = (file) => fs.readFileSync(file, 'utf8');

// 两个入口都须支持离线打开。版本参数只影响浏览器缓存，不属于文件名。
function assets(directory) {
  const html = read(path.join(directory, 'index.html'));
  const paths = [];
  for (const [, url] of html.matchAll(/<(?:script|img|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) {
    if (url.startsWith('data:')) continue;
    assert.doesNotMatch(url, /^(?:\/|[a-z]+:)/i, '入口资源须使用相对路径');
    const file = path.resolve(directory, url.split(/[?#]/)[0]);
    assert.ok(fs.existsSync(file), '入口缺少资源 ' + url);
    paths.push(file);
  }
  return paths;
}

test('工作台完整加载业务模块与样式，设计稿只共享 assets', () => {
  const references = assets(web);
  const sources = fs
    .readdirSync(web, { recursive: true })
    .filter((name) => /\.(?:js|css)$/.test(name))
    .map((name) => path.join(web, name));
  assert.deepEqual(references.filter((file) => /\.(?:js|css)$/.test(file)).sort(), sources.sort());
  for (const file of assets(path.join(root, 'design'))) {
    if (file.startsWith(web + path.sep)) {
      assert.equal(path.relative(web, file).split(path.sep)[0], 'assets');
    }
  }
});

test('按页面顺序加载流程模块，无 DOM、无计时器，依赖先于调用方', () => {
  const context = vm.createContext({});
  const loaded = new Set();
  const directory = path.join(web, 'flow');
  for (const file of assets(web).filter((file) => file.startsWith(directory + path.sep))) {
    assert.equal(path.extname(file), '.js');
    const source = read(file);
    assert.doesNotMatch(source, /\b(?:document|window|setInterval|setTimeout|requestAnimationFrame)\b/, file);
    for (const [, relative] of source.matchAll(/require\(['"]([^'"]+)['"]\)/g)) {
      assert.ok(loaded.has(path.resolve(path.dirname(file), relative)), file + ' 依赖未先加载的 ' + relative);
    }
    vm.runInContext(source, context, { filename: file });
    loaded.add(file);
  }
  const browserFlow = vm.runInContext('RelayFlow', context);
  const nodeFlow = require('../web/flow/engine.js');
  assert.deepEqual(Object.keys(browserFlow).sort(), Object.keys(nodeFlow).sort());
  for (const [id] of nodeFlow.cases.entries()) {
    const session = browserFlow.create(id, true);
    const expected = nodeFlow.create(id, true);
    assert.equal(session.owner, expected.owner);
    assert.equal(browserFlow.description(session).script, nodeFlow.description(expected).script);
  }
});

test('后台模型和质检依赖可在页面顺序中加载，普通消息和异常共用同一存储键', () => {
  const context = vm.createContext({});
  const pure = new Set([
    'monitor/model.js',
    'monitor/samples.js',
    'monitor/observations.js',
    'monitor/metrics.js',
    'monitor/analysis/metrics.js',
    'monitor/review/ledger.js',
    'monitor/review/exceptions.js',
    'monitor/review/model.js',
  ]);
  for (const file of assets(web)) {
    const relative = path.relative(web, file).split(path.sep).join('/');
    if (relative.startsWith('flow/') || pure.delete(relative)) {
      vm.runInContext(read(file), context, { filename: file });
    }
  }
  assert.equal(pure.size, 0);
  assert.ok(
    vm.runInContext(
      `(() => {
    const session=RelayFlow.create(4);
    RelayFlow.decline(session,RelayFlow.prepare(session));
    const data=monitorModel.create([session],()=>[]).read();
    const ledger=reviewModel.create({length:0});
    ledger.enrich(data,'live');
    return data.messages[0].reviewKey === data.exceptions[0].reviewKey;
  })()`,
      context
    )
  );
});

/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS test runner supports NODE_PATH. */
/* Run against a local production/dev server. Requires Playwright (or NODE_PATH
 * pointing to the bundled runtime). All API requests are mocked: no API key,
 * external model calls, or application database writes. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const base = process.env.PAPERTRACE_TEST_URL || 'http://localhost:3217';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'papertrace-p0-'));
const papers = [1, 2].map(id => ({
  id, paper_id: `P${id}`, title: `Remote work study ${id}`, year: 2024,
  authors: [`Researcher ${id}`], abstract: 'Measured productivity results.',
  citation_count: 4, doi: null, url: null, source: 'openalex',
}));
const claims = papers.map((paper, i) => ({
  id: i + 1, paper_id: paper.id, subject: 'software engineers',
  intervention: 'remote work', conclusion: i ? 'Output decreased' : 'Output increased',
  direction: i ? 'negative' : 'positive',
}));
const cell = { relation: 'contradict', confidence: 0.8, reason: 'Different output directions.' };
const self = { relation: 'unrelated', confidence: 1, reason: 'self' };
const report = {
  task_id: 'p0', query: 'remote work productivity', papers, claims,
  matrix: [[self, cell], [cell, self]],
  stats: { papers_count: 2, claims_count: 2, contradict_pairs: 1, support_pairs: 0 },
  timeline: [], data_fetched_at: '2026-11-04T00:00:00Z',
  review: '两项研究报告了不同的产出变化[1][2]。',
  recommendations: { questions: [], methods: [] },
  discovery: {
    plan: { search_queries: ['remote', 'telework'], stop_when: '两种工作模式都有样本' },
    rounds: [
      { query: 'remote', intent: 'initial', returned: 0, duplicates: 0, added: 0, total: 0, facet_counts: {} },
      { query: 'telework', intent: 'rewrite', reason: '首轮为空', returned: 5, off_topic: 1, duplicates: 0, added: 2, total: 2, facet_counts: { output: 2 }, ranking: { mode: "academic", candidates: 4, reranked: 4, protected: 4, swapped: 0, feedback_stop: "pool_exhausted", semantic_vetoes: 0 } },
    ],
    decision: { reason: 'model_stop', summary: '已覆盖两种工作模式' },
  },
  verification: {
    quote_audit: { total: 2, initial: 0, matched: 1, repair_status: 'completed',
      matches: { 1: { text: papers[0].abstract, source: 'repair' } } },
    verification_scope: 'structure_only', structure_valid: true,
    content_verified: false, grounded: null, citation_coverage: 1,
    warnings: ['仅检查引用编号与矩阵结构。'],
  },
};
const run = {
  run_id: 'p0', task_id: 'p0', status: 'completed', current_phase: 'finalize',
  progress: '完成', pending_question: null, error_code: null, error_message: null,
  step_count: 7, token_usage: 100, created_at: '', updated_at: '',
};

function contrast(a, b) {
  const luminance = rgb => {
    const c = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => {
      v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  };
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    let fixture = structuredClone(report), currentRun = { ...run };
    let traceFailures = 0, resultFailures = 0, exportFailures = 1, analysisFailures = 1;
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      const send = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (route.request().method() === 'OPTIONS') return send({});
      if (url.pathname.endsWith('/trace')) {
        if (traceFailures-- > 0) return send({ detail: 'test trace failure' }, 503);
        return send({ run_id: 'p0', steps: [], tool_calls: [] });
      }
      if (url.pathname.endsWith('/events')) return send({ events: [] });
      if (url.pathname.includes('/api/result/')) {
        if (resultFailures-- > 0) return send({ detail: 'test result failure' }, 503);
        return send(fixture);
      }
      if (url.pathname.includes('/api/export/')) {
        if (exportFailures-- > 0) return send({ detail: 'test export failure' }, 503);
        return route.fulfill({ contentType: 'text/markdown', body: '# Test export', headers: { 'content-disposition': 'attachment; filename="test.md"' } });
      }
      if (url.pathname === '/api/analyze') {
        if (analysisFailures-- > 0) return send({ detail: 'test analysis failure' }, 503);
        fixture = { ...structuredClone(report), task_id: 'next', query: 'New research task' };
        return send({ task_id: 'next' });
      }
      if (url.pathname.endsWith('/input')) return send({ detail: 'test input failure' }, 503);
      if (url.pathname.includes('/api/agent/runs/')) return send(currentRun);
      throw new Error(`Unexpected request: ${url.pathname}`);
    });
    const visible = async text => page.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });
    const section = async name => page.getByRole('navigation').getByRole('button', { name, exact: false }).click();
    await page.goto(`${base}/result/p0`);
    await visible('结构检查通过');
    await visible('改写查询 · telework');
    await visible('排除 1 篇未命中原计划关键词的候选');
    await visible('MedCPT 排名融合 · 候选 4');
    await visible('语义拦截 0');
    await visible('模型主动停止 · 已覆盖两种工作模式');
    await page.getByText('查看初始检索计划').click();
    await page.getByText('telework', { exact: true }).waitFor();
    await visible('内容支持关系未核验');
    assert.equal(await page.getByText('共识对', { exact: true }).count(), 0);
    assert.equal(await page.getByText('分歧率', { exact: false }).count(), 0);
    await visible('正向标签');
    const colors = await page.locator('.text-text-muted').first().evaluate(el => ({
      fg: getComputedStyle(el).color,
      bg: getComputedStyle(document.querySelector('.bg-bg-surface')).backgroundColor,
    }));
    assert.ok(contrast(colors.fg, colors.bg) >= 4.5, JSON.stringify(colors));
    await page.screenshot({ path: path.join(output, 'overview.png'), fullPage: true });

    await visible('摘要原文定位 · 1/2');
    await section('全部主张');
    await visible('未定位到摘要原文');
    await page.getByText('查看摘要原文 · 补查命中').click();
    await visible(papers[0].abstract);
    await section('AI 智能解读');
    await visible('摘要级综述草稿');
    await page.getByRole('button', { name: '导出 ▾', exact: true }).click();
    await page.getByRole('button', { name: 'Markdown 报告 (.md)', exact: true }).click();
    await visible('导出失败');
    await visible('摘要级综述草稿');
    await page.getByRole('button', { name: '关闭提示', exact: true }).click();
    await page.getByRole('button', { name: '导出 ▾', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Markdown 报告 (.md)', exact: true }).click();
    await download;
    await page.getByRole('button', { name: '重新分析', exact: true }).click();
    await visible('重新分析失败');
    await visible('摘要级综述草稿');
    await page.getByRole('button', { name: '重新分析', exact: true }).click();
    await page.waitForURL('**/result/next');
    await visible('New research task');

    await section('核心矛盾');
    await visible('判定分数 ≥ 0.75');
    assert.equal(await page.getByText('强矛盾', { exact: true }).count(), 0);
    await section('关系矩阵');
    await visible('尚无可靠判定');
    await page.locator('canvas').first().waitFor();
    await page.screenshot({ path: path.join(output, 'matrix.png'), fullPage: true });
    await section('矛盾网络');
    await visible('均为正向标签');
    assert.equal(await page.getByText('支持立场', { exact: true }).count(), 0);

    fixture = { ...structuredClone(report), verification: { grounded: true, citation_coverage: 1 } };
    traceFailures = 1;
    await page.goto(`${base}/result/legacy`);
    await visible('结构检查状态未知');
    await visible('执行记录暂时无法更新');
    await page.getByRole('alert').filter({ hasText: '执行记录暂时无法更新' }).waitFor({ state: 'hidden', timeout: 15000 });
    await visible('内容支持关系未核验');

    fixture = { ...structuredClone(report), claims: [], matrix: [], verification: null,
      stats: { papers_count: 2, claims_count: 0, contradict_pairs: 0, support_pairs: 0 } };
    resultFailures = 1;
    await page.goto(`${base}/result/empty`);
    await visible('加载暂时失败');
    await visible('暂无可统计主张');
    assert.equal(await page.getByText('100%', { exact: false }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const queryWidth = await page.getByText('remote work productivity', { exact: true }).evaluate(el => el.getBoundingClientRect().width);
    assert.ok(queryWidth >= 250, `Mobile title squeezed to ${queryWidth}px`);
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });

    currentRun = { ...run, status: 'waiting_input', pending_question: '请补充研究对象' };
    await page.goto(`${base}/result/waiting`);
    await page.getByLabel('请补充研究对象').fill('软件工程师');
    await page.getByTitle('提交补充信息').click();
    await visible('操作未完成');
    assert.equal(await page.getByLabel('请补充研究对象').inputValue(), '软件工程师');
    assert.deepEqual(pageErrors, []);
    console.log(`PASS: P0 browser regressions; screenshots: ${output}`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

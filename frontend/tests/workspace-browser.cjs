/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const base = process.env.PAPERTRACE_TEST_URL || "http://127.0.0.1:33170";
const out = fs.mkdtempSync(path.join(os.tmpdir(), "papertrace-workspace-"));
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 880 } });
    page.setDefaultTimeout(7000);
    const errors = [],
      requests = [];
    const run = {
      run_id: "ui-test",
      task_id: "ui-test",
      status: "running",
      current_phase: "discover",
      progress: "正在检索相关文献",
      pending_question: null,
      error_code: null,
      error_message: null,
      step_count: 3,
      token_usage: 874,
      created_at: new Date(Date.now() - 66000).toISOString(),
      updated_at: new Date().toISOString(),
    };
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/**", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (req.method() === "OPTIONS") return route.fulfill({ status: 200, body: "" });
      requests.push(url.pathname);
      const send = (json, status = 200) => route.fulfill({ status, json });
      if (url.pathname === "/api/analyze") {
        assert.equal(req.postDataJSON().limit, 10);
        return send({ task_id: "ui-test" });
      }
      if (url.pathname.endsWith("/events"))
        return send({
          events:
            url.searchParams.get("after_seq") === "0"
              ? [{ sequence: 1, message: "已检索到 8 篇带摘要的论文", phase: "discover" }]
              : [],
        });
      if (url.pathname.endsWith("/trace"))
        return send({
          steps: [
            {
              id: "step",
              phase: "discover",
              sequence: 3,
              action_summary: "按计划补查另一组关键词",
              model_name: "test",
              input_tokens: 723,
              output_tokens: 151,
            },
          ],
          tool_calls: [
            {
              id: "t1",
              duration_ms: 210,
              tool_name: "search_papers",
              status: "success",
              result_summary: "完成检索",
            },
          ],
        });
      if (url.pathname.endsWith("/cancel")) run.status = "cancelled";
      if (url.pathname.endsWith("/retry")) {
        run.status = "running";
        run.error_message = null;
      }
      return send(run);
    });
    const snap = async (name) => page.screenshot({ path: path.join(out, name + ".png") });
    const visible = (t) => page.getByText(t, { exact: false }).first().waitFor();
    const click = (t) => page.getByText(t, { exact: true }).first().click();
    const noOverflow = async (where) =>
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), where);
    const section = async (t) => {
      if (page.viewportSize().width <= 860) await page.getByLabel("打开菜单").click();
      await page.getByRole("navigation").getByRole("button", { name: t }).click();
    };
    await page.goto(base);
    await page.getByRole("textbox").waitFor();
    const loadedFonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.family);
    });
    for (const name of ["Inter Variable", "Noto Sans SC Variable"])
      assert.ok(
        loadedFonts.some((family) => family.includes(name)),
        name,
      );
    const start = page.getByRole("button", { name: "开始研究" });
    assert.ok(await start.isDisabled());
    const question = page.getByRole("textbox");
    const initialHeight = await question.evaluate((el) => el.clientHeight);
    await question.fill("比较不同研究方法的结论和局限。".repeat(17));
    assert.ok((await question.evaluate((el) => el.clientHeight)) > initialHeight);
    await noOverflow("long question");
    await question.fill("");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await click("研究模板");
    assert.equal(await page.locator(".ideas").evaluate((el) => getComputedStyle(el).animationName), "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator(".idea").first().click();
    await visible("请替换");
    assert.ok(await start.isDisabled());
    await page.getByRole("textbox").fill("比较两种方法");
    assert.ok(await start.isEnabled());
    await click("推荐问题");
    await page.locator(".idea").first().hover();
    await page.locator(".idea").first().click();
    assert.ok(await start.isEnabled());
    assert.ok(await page.getByRole("textbox").evaluate((el) => el === document.activeElement));
    await snap("focus");
    await page.keyboard.press("Control+k");
    await visible("还没有研究记录");
    await page.keyboard.press("Escape");
    await click("换一组");
    await visible("远程办公");
    await click("学术来源");
    await visible("OpenAlex");
    await click("最多 20 篇");
    await click("10");
    await visible("最多 10 篇");
    await click("查看示例报告");
    await visible("研究综述");
    assert.equal(requests.length, 0);
    await snap("report");
    const index = page.locator(".report-wrap > .paper-index");
    await index.waitFor();
    const ref = (n) => page.getByLabel("查看引用来源 " + n, { exact: true }).first();
    const highlighted = index.locator('[data-preview="true"]');
    await ref(1).hover();
    await highlighted.waitFor();
    assert.ok((await highlighted.innerText()).includes("[1]"));
    await page.mouse.move(10, 10);
    await highlighted.waitFor({ state: "hidden" });
    await ref(2).focus();
    await highlighted.waitFor();
    assert.ok((await highlighted.innerText()).includes("[2]"));
    await page.keyboard.press("Tab");
    await highlighted.waitFor({ state: "hidden" });
    await page.locator(".index-toggle").click();
    await index.waitFor({ state: "hidden" });
    await page.locator(".index-toggle").click();
    await index.locator("button.index-row").nth(1).click();
    await visible("引用来源 [2]");
    await page.keyboard.press("Escape");
    await page.getByLabel("查看引用来源 1", { exact: true }).first().click();
    await visible("这篇论文中的主张");
    await click("展开论文摘要");
    await snap("source");
    await page.keyboard.press("Escape");
    await section("全部主张");
    for (const i of [1, 6]) await page.getByLabel("选择主张 " + i, { exact: true }).check();
    assert.ok(await page.getByLabel("选择主张 3", { exact: true }).isDisabled());
    await click("并排对照");
    await visible("主张对照");
    await snap("compare");
    await page.keyboard.press("Escape");
    await page.getByTitle("清空选择").click();
    assert.equal(await page.locator(".claim-select:checked").count(), 0);
    await section("论文列表");
    await page.getByLabel("筛选论文").fill("no matching source");
    await visible("此筛选条件下没有论文");
    await section("执行轨迹");
    await visible("历史工具调用");
    await click("导出 ▾");
    const download = page.waitForEvent("download");
    await click("Markdown 报告 (.md)");
    assert.ok((await download).suggestedFilename().endsWith(".md"));
    await page.setViewportSize({ width: 360, height: 800 });
    await section("概览");
    await page.locator(".sheet-trigger").click();
    await page.locator("dialog .index-row").first().click();
    await visible("引用来源 [1]");
    await page.keyboard.press("Escape");
    await page.locator("dialog .index-row").first().waitFor();
    await page.keyboard.press("Escape");
    await page.locator("dialog").waitFor({ state: "hidden" });
    for (const name of [
      "概览",
      "AI 智能解读",
      "论文列表",
      "全部主张",
      "核心矛盾",
      "矛盾网络",
      "关系矩阵",
      "执行轨迹",
    ]) {
      await section(name);
      if (name === "关系矩阵") await page.locator("canvas").first().waitFor();
      if (name === "矛盾网络") await visible("暂无连线");
      await page.waitForTimeout(280);
      await noOverflow(name);
      await snap("mobile-" + name);
    }
    assert.equal(requests.length, 0);
    await page.goto(base);
    await page.locator(".idea").first().click();
    await click("最多 20 篇");
    await click("10");
    await start.click();
    await visible("正在检索相关文献");
    await noOverflow("pending");
    await snap("progress");
    await page.getByText("工具调用 · 1", { exact: true }).click();
    await visible("search_papers");
    await page.getByTitle("收藏研究").click();
    await page.getByTitle("取消收藏").waitFor();
    await page.setViewportSize({ width: 1360, height: 880 });
    await snap("progress-desktop");
    await click("取消");
    await visible("任务已取消");
    await click("新建研究");
    await click("我的收藏");
    await page.locator("dialog a").first().waitFor();
    await page.keyboard.press("Escape");
    run.status = "failed";
    run.error_message = "论文源暂时不可用";
    await page.goto(base + "/result/ui-test");
    await visible("论文源暂时不可用");
    await snap("failed");
    await click("重试");
    await visible("正在分析");
    await page.goto(base);
    await page.getByLabel("收起侧栏").click();
    await page.getByLabel("展开侧栏").click();
    await click("使用指南");
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    console.log("PASS workspace", out);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

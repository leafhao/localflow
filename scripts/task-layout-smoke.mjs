import { _electron as electron } from "playwright";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-task-layout-"));
const env = { ...process.env, LOCALFLOW_DATA_DIR: dir, NODE_NO_WARNINGS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const cli = (op, input = {}) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [join(root, "dist/desktop/cli.cjs"), op, JSON.stringify(input)],
      { env, encoding: "utf8" },
    ),
  );
const project = cli("create_project", { name: "任务布局验证", prefix: "LAY" });
const issue = cli("create_issue", {
  project_id: project.id,
  title: "长任务底部布局检查",
  description:
    "# 长任务说明\n\n" + "包含说明、验收与成果的长内容。\n\n".repeat(250),
  handoff: {
    current: "当前状态\n".repeat(100),
    decisions: "依据",
    questions: "待处理",
    next: "检查布局",
  },
});
const executablePath = process.env.LOCALFLOW_APP_EXECUTABLE,
  baseline = process.argv.includes("--baseline");
const out = join(root, "output/playwright");
mkdirSync(out, { recursive: true });
const errors = [],
  checks = [];
let app;
const metrics = (page) =>
  page.locator(".task-modal").evaluate((el) => {
    const rect = (n) => {
      const r = n.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height };
    };
    const actions = el.querySelector(".issue-actions"),
      footer = el.querySelector(".modal-footer"),
      scroll = el.querySelector(".editor-scroll");
    return {
      actions: rect(actions),
      footer: rect(footer),
      scroll: rect(scroll),
      actionsClient: actions.clientHeight,
      actionsScroll: actions.scrollHeight,
      children: [...actions.children].map((n) => ({
        ...rect(n),
        name: n.textContent.trim(),
        hit: [0.15, 0.85].every((t) => {
          const r = n.getBoundingClientRect();
          const at = document.elementFromPoint(
            r.x + r.width / 2,
            r.y + r.height * t,
          );
          return at === n || n.contains(at);
        }),
      })),
      viewport: innerHeight,
    };
  });
try {
  app = await electron.launch({
    args: executablePath ? [] : [root],
    ...(executablePath ? { executablePath } : {}),
    env,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.context().setOffline(true);
  await page.getByText(issue.title, { exact: true }).first().click();
  const sizes = baseline
    ? [[1000, 700, 1]]
    : [
        [1200, 850, 1],
        [1000, 700, 1],
        [1000, 700, 1.25],
      ];
  for (const [width, height, zoom] of sizes) {
    await app.evaluate(
      ({ BrowserWindow }, { width, height, zoom }) => {
        const w = BrowserWindow.getAllWindows()[0];
        w.setContentSize(width, height);
        w.webContents.setZoomFactor(zoom);
      },
      { width, height, zoom },
    );
    for (const theme of baseline ? ["light"] : ["light", "dark"]) {
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
        document.documentElement.style.colorScheme = t;
      }, theme);
      for (const tab of baseline
        ? ["任务与验收"]
        : ["任务与验收", "续接记录", "评论与活动"]) {
        await page.getByRole("button", { name: tab, exact: true }).click();
        await page.locator(".task-modal .editor-scroll").evaluate((e) => {
          e.scrollTop = e.scrollHeight;
        });
        // Wait for resize and layout to settle before hit testing, without changing user data.
        await page.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            ),
        );
        const m = await metrics(page);
        if (baseline) {
          console.log(JSON.stringify({ baseline: true, ...m }));
          await page.screenshot({ path: join(out, "task-layout-before.png") });
          continue;
        }
        assert.ok(
          m.actions.height >= 50,
          `action bar collapsed: ${JSON.stringify(m)}`,
        );
        assert.ok(
          m.actions.bottom <= m.footer.top + 1,
          "action bar overlaps footer",
        );
        assert.ok(
          m.scroll.bottom <= m.actions.top + 1,
          "content overlaps action bar",
        );
        assert.ok(
          m.footer.bottom <= m.viewport + 1,
          "save footer outside viewport",
        );
        assert.ok(m.scroll.height > 80, "no usable content area");
        for (const c of m.children) {
          assert.ok(c.bottom <= m.actions.bottom + 1, `${c.name} clipped`);
          assert.ok(c.hit, `${c.name} obscured`);
        }
        if (tab === "任务与验收") {
          await page
            .getByLabel("归档此任务（保留关系与历史）")
            .waitFor({ state: "visible" });
          await page
            .getByRole("button", { name: "复制任务链接", exact: true })
            .click();
          const copied = await app.evaluate(({ clipboard }) =>
            clipboard.readText(),
          );
          assert.equal(copied, `localflow://issue/${issue.id}`);
          const png = await app.evaluate(async ({ BrowserWindow }) =>
            (await BrowserWindow.getAllWindows()[0].capturePage())
              .toPNG()
              .toString("base64"),
          );
          writeFileSync(
            join(out, `task-layout-${theme}-${width}-${zoom}.png`),
            Buffer.from(png, "base64"),
          );
        }
        checks.push(
          `${width}×${height} / ${zoom * 100}% / ${theme} / ${tab}: bottom actions and save footer unobstructed`,
        );
      }
    }
  }
  if (!baseline) {
    await page.getByRole("button", { name: "任务与验收", exact: true }).click();
    await page
      .getByLabel("任务标题", { exact: true })
      .fill("底部保存操作已验证");
    await page.getByRole("button", { name: "保存任务", exact: true }).click();
    await page
      .getByRole("dialog", { name: "任务详情", exact: true })
      .waitFor({ state: "hidden" });
    assert.equal(
      cli("get_issue", { id: issue.id }).issue.title,
      "底部保存操作已验证",
    );
    checks.push(
      "save button persists changes at smallest window and 125% zoom",
    );
    assert.deepEqual(errors, []);
    const report = {
      ok: true,
      mode: executablePath ? "packaged" : "source",
      checks,
      errors,
      workspace: "temporary isolated workspace",
    };
    writeFileSync(
      join(root, `docs/verification/task-layout-${report.mode}.json`),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report, null, 2));
  }
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}

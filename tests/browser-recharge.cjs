/* Use an installed Playwright, or set PLAYWRIGHT_MODULE_PATH to the bundled module. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const baseURL = process.env.MICROMOVE_URL || 'http://127.0.0.1:5173';
const output = path.resolve('docs/qa');
fs.mkdirSync(output, { recursive: true });
const prefs = { durationMin: .5, sessionDurationSec: 30, targetAreas: ['肩颈'], space: '小空间', intensity: '温和', updatedAt: '2026-12-03T00:00:00Z' };
const clockTime = new Date('2026-12-03T10:00:00+08:00');
const key = 'microMovement.recharge.v1';
const results = [];
let browser;
async function context(options = {}) {
  const ctx = await browser.newContext({ viewport: { width: options.width || 390, height: 844 }, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install({ time: clockTime });
  await page.addInitScript(({ prefs, seed, random }) => {
    if (!localStorage.getItem('qa.initialized')) {
      if (prefs) localStorage.setItem('microMovement.preferences', JSON.stringify(prefs));
      for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, JSON.stringify(value));
      localStorage.setItem('qa.initialized', 'true');
    }
    if (random !== undefined) Math.random = () => random;
  }, { prefs: options.onboarding ? null : prefs, seed: options.seed || {}, random: options.random });
  page.setDefaultTimeout(12000);
  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await page.getByText('MicroMove', { exact: true }).waitFor();
  return { ctx, page, errors };
}
async function state(page) { return page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{"instances":[],"favorites":[],"views":[]}'), key); }
async function noOverflow(page) { assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'horizontal overflow'); }
async function run(name, action) {
  try { await action(); results.push({ name, passed: true }); console.log('PASS', name); }
  catch (error) { results.push({ name, passed: false, error: error.stack }); console.error('FAIL', name, error.message); }
}
async function finishPractice(page, maxSeconds = 140) {
  const start = page.getByRole('button', { name: '立即开始', exact: true });
  if (await start.isVisible()) await start.click();
  for (let second = 0; second < maxSeconds; second++) {
    if (await page.getByRole('button', { name: '回到首页', exact: true }).isVisible()) return;
    await page.clock.runFor(1000);
  }
  throw new Error('practice did not reach completion');
}
(async () => {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true });
  await run('首次使用两步偏好流程保持可用', async () => {
    const { ctx, page, errors } = await context({ onboarding: true });
    await page.getByRole('button', { name: '选择 1 分钟', exact: true }).click();
    await page.getByRole('button', { name: /肩颈/ }).click();
    await page.getByRole('button', { name: '开始我的第一组微运动' }).click();
    await page.getByText('准备一下，马上开始', { exact: true }).waitFor();
    await finishPractice(page);
    await page.getByRole('button', { name: '继续', exact: true }).click();
    await page.locator('.movement-entry').waitFor();
    assert.equal(await page.locator('nav button').count(), 3);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await run('首页移动端布局、坐站选择、本次调整和返回路径', async () => {
    const { ctx, page, errors } = await context();
    await page.locator('.movement-entry').waitFor();
    await noOverflow(page);
    await page.screenshot({ path: path.join(output, 'home-390.png'), fullPage: true });
    assert.equal(await page.locator('nav button').allTextContents().then(x => x.join('/')), '首页/动作库/我的');
    assert.equal(await page.locator('.today-recharge strong').allTextContents().then(x => x.join('/')), '0/0');
    assert.equal(await page.locator('.recharge-home img').count(), 1);
    assert(!(await page.locator('.recharge-home').innerText()).includes('%'));
    const before = await page.evaluate(() => localStorage.getItem('microMovement.preferences'));
    await page.locator('.movement-start').click();
    await page.getByRole('dialog', { name: '选择坐姿或站姿' }).waitFor();
    await page.getByRole('dialog', { name: '选择坐姿或站姿', exact: true }).getByRole('button', { name: '本次调整', exact: true }).click();
    await page.getByRole('heading', { name: '本次调整', exact: true }).waitFor();
    await page.getByRole('button', { name: '直接开始', exact: true }).click();
    await page.getByRole('button', { name: '开始跟练', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('microMovement.preferences')), before);
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.getByRole('button', { name: '我的任务', exact: false }).click();
    await page.getByRole('tab', { name: '待完成' }).waitFor();
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.locator('.quest-entry').click();
    await page.getByRole('button', { name: '我的任务', exact: true }).click();
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.getByRole('button', { name: '领取任务' }).waitFor();
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.getByRole('button', { name: '我的', exact: true }).click();
    await page.getByRole('button', { name: /本月累计回电.*查看回电日历/ }).click();
    await page.getByRole('heading', { name: '回电日历', exact: true }).waitFor();
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.getByText('MicroMove 用户', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await run('浏览持久化、多任务领取、开始不计完成、收藏重做及幂等完成', async () => {
    const { ctx, page, errors } = await context();
    await page.locator('.quest-entry').click();
    await page.getByRole('button', { name: '领取任务' }).waitFor();
    await page.screenshot({ path: path.join(output, 'quest-390.png'), fullPage: true });
    const first = (await state(page)).views[0].key;
    await page.getByRole('button', { name: '换一个' }).click();
    assert.notEqual((await state(page)).views.at(-1).key, first);
    assert.equal((await state(page)).instances.length, 0);
    await page.getByRole('button', { name: '收藏任务', exact: true }).click();
    await page.getByRole('button', { name: '领取任务' }).click();
    await page.getByRole('button', { name: '现在开始' }).click();
    assert.equal((await state(page)).instances[0].status, 'pending');
    await page.getByRole('button', { name: '我的任务', exact: true }).click();
    await page.getByRole('button', { name: /发现回电任务/ }).click();
    await page.getByRole('button', { name: '领取任务' }).click();
    assert.equal((await state(page)).instances.length, 2);
    await page.reload();
    await page.getByRole('button', { name: /我的任务/ }).click();
    assert.equal(await page.locator('.quest-list-card').count(), 2);
    await page.getByRole('tab', { name: '收藏', exact: true }).click();
    await page.getByRole('button', { name: '重新执行' }).click();
    assert.equal((await state(page)).instances.length, 2);
    await page.getByRole('button', { name: '我完成啦', exact: true }).evaluate(button => { button.click(); button.click(); });
    assert.equal((await state(page)).instances.filter(x => x.status === 'completed').length, 1);
    await page.getByText('又给自己回了一点电！', { exact: true }).waitFor();
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.getByRole('button', { name: '重新执行' }).click();
    assert.equal((await state(page)).instances.length, 3);
    await page.getByRole('button', { name: '移除任务', exact: true }).click();
    assert.equal((await state(page)).instances.filter(x => x.status === 'completed').length, 1);
    await page.getByRole('tab', { name: '已完成' }).click();
    assert.equal(await page.locator('.quest-list-card').count(), 1);
    await noOverflow(page);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  for (const [type, random] of [['身体回电', 0], ['精神回电', .99]]) await run(`${type}单独完成、刷新后统计、零运动时长及回电日历`, async () => {
    const { ctx, page, errors } = await context({ random });
    await page.locator('.quest-entry').click();
    await page.locator('.quest-type').filter({ hasText: type }).waitFor();
    await page.getByRole('button', { name: '领取任务' }).click();
    await page.getByRole('button', { name: '我完成啦', exact: true }).click();
    await page.reload();
    assert.deepEqual(await page.locator('.today-recharge strong').allTextContents(), ['0', '1']);
    await page.getByRole('button', { name: '我的', exact: true }).click();
    await page.getByText('本月累计回电', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('3日已回电', { exact: true }).count(), 1);
    assert((await page.locator('body').innerText()).includes('0 秒'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  for (const [mode, button] of [['坐姿', '这组坐着做'], ['站姿', '站起来做！']]) await run(`${mode}原推荐→预览→完整跟练→有效完成与统计`, async () => {
    const { ctx, page, errors } = await context();
    await page.locator('.movement-start').click();
    await page.getByRole('button', { name: button, exact: true }).click();
    await page.getByRole('button', { name: '开始跟练', exact: true }).waitFor();
    await page.getByRole('button', { name: '开始跟练', exact: true }).click();
    await finishPractice(page);
    const sessions = await page.evaluate(() => JSON.parse(localStorage.getItem('microMovement.sessions') || '[]'));
    assert.equal(sessions.length, 1);
    assert(sessions[0].actualCompletedSec >= sessions[0].plannedDurationSec);
    await page.getByRole('button', { name: '回到首页', exact: true }).click();
    assert.deepEqual(await page.locator('.today-recharge strong').allTextContents(), ['1', '0']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await run('跳过/退出无效跟练不影响既有任务打卡；原收藏、动作组、提醒可访问', async () => {
    const seed = { likedExerciseGroupIds: { neck_side_tilt: '2026-12-01' }, 'microMovement.savedMovementGroups': [{ id: 'legacy-group', name: '原有动作组', exerciseIds: ['neck_side_tilt_left', 'neck_side_tilt_right'], durations: [15,15], savedAt: '2026-12-01T00:00:00Z' }], 'microMovement.reminderSettings': { enabled: true, times: ['11:00'] } };
    const { ctx, page, errors } = await context({ seed });
    await page.locator('.quest-entry').click();
    await page.getByRole('button', { name: '领取任务' }).click();
    await page.getByRole('button', { name: '我完成啦', exact: true }).click();
    await page.reload();
    await page.locator('.movement-start').click();
    await page.getByRole('button', { name: '这组坐着做', exact: true }).click();
    await page.getByRole('button', { name: '开始跟练', exact: true }).click();
    await page.getByRole('button', { name: '立即开始', exact: true }).click();
    await page.getByRole('button', { name: '跳过', exact: true }).click();
    for (let i=0;i<60 && !(await page.locator('.completion-page').isVisible());i++) {
      await page.clock.runFor(1000);
      await page.clock.runFor(20);
    }
    await page.getByText('本次放松结束', { exact: true }).waitFor();
    assert((await page.locator('.completion-metrics').innerText()).includes('1个动作'));
    await page.getByRole('button', { name: '继续', exact: true }).click();
    await page.locator('.movement-entry').waitFor();
    assert.deepEqual(await page.locator('.today-recharge strong').allTextContents(), ['0', '1']);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('microMovement.sessions') || '[]').length), 0);
    await page.getByRole('button', { name: '动作库', exact: true }).click();
    await page.getByRole('button', { name: '我的动作组', exact: true }).click();
    await page.getByText('原有动作组', { exact: true }).waitFor();
    await page.getByRole('button', { name: '我的', exact: true }).click();
    await page.getByRole('button', { name: '提醒', exact: true }).click();
    assert.equal(await page.locator('input[type=time]').first().inputValue(), '11:00');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('likedExerciseGroupIds')).neck_side_tilt), '2026-12-01');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await run('动作库单动作、成对动作双侧完成及取消另一侧的原判定', async () => {
    const { ctx, page, errors } = await context();
    await page.getByRole('button', { name: '动作库', exact: true }).click();
    await page.getByRole('button', { name: /双手前推上背伸展/ }).first().click();
    await page.getByRole('button', { name: '喜欢', exact: true }).click();
    await page.getByRole('button', { name: '取消喜欢', exact: true }).waitFor();
    await page.getByRole('button', { name: '立即跟练', exact: true }).click();
    await finishPractice(page);
    let sessions = await page.evaluate(() => JSON.parse(localStorage.getItem('microMovement.sessions') || '[]'));
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].source, 'exercise_library');
    assert.equal(sessions[0].movementCount, 1);
    await page.getByRole('button', { name: '回到首页', exact: true }).click();
    await page.getByRole('button', { name: /颈部侧屈拉伸/ }).first().click();
    await page.getByRole('button', { name: '立即跟练', exact: true }).click();
    await page.getByRole('button', { name: '立即开始', exact: true }).click();
    for (let i = 0; i < 20 && !(await page.getByRole('button', { name: '取消另一侧' }).isVisible()); i++) await page.clock.runFor(1000);
    await page.getByRole('button', { name: '取消另一侧' }).click();
    await page.getByText('本次放松结束', { exact: true }).waitFor();
    await page.getByRole('button', { name: '继续', exact: true }).click();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('microMovement.sessions') || '[]').length), 1);
    await page.getByRole('button', { name: /颈部侧屈拉伸/ }).first().click();
    await page.getByRole('button', { name: '立即跟练', exact: true }).click();
    await finishPractice(page);
    sessions = await page.evaluate(() => JSON.parse(localStorage.getItem('microMovement.sessions') || '[]'));
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].movementCount, 2);
    assert.equal(sessions[0].source, 'exercise_library');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await run('跨当地午夜保留待完成，完成按新日期入账且刷新后保留', async () => {
    const { ctx, page, errors } = await context();
    await page.clock.setSystemTime(new Date('2026-12-03T23:59:59+08:00'));
    await page.locator('.quest-entry').click();
    await page.getByRole('button', { name: '领取任务' }).click();
    await page.clock.setSystemTime(new Date('2026-12-04T00:00:01+08:00'));
    await page.reload();
    await page.getByRole('button', { name: /我的任务/ }).click();
    assert.equal(await page.locator('.quest-list-card').count(), 1);
    await page.getByRole('button', { name: '我完成啦', exact: true }).click();
    const record = (await state(page)).instances[0];
    assert.equal(record.claimedDate, '2026-12-03');
    assert.equal(record.completedDate, '2026-12-04');
    await page.reload();
    assert.deepEqual(await page.locator('.today-recharge strong').allTextContents(), ['0', '1']);
    await page.getByRole('button', { name: '我的', exact: true }).click();
    assert.equal(await page.getByLabel('4日已回电', { exact: true }).count(), 1);
    assert.equal(await page.getByLabel('3日已回电', { exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await run('320/390/768 宽度新页面无横向溢出', async () => {
    for (const width of [320, 390, 768]) {
      const { ctx, page, errors } = await context({ width });
      await page.locator('.quest-entry').waitFor(); await noOverflow(page);
      await page.locator('.quest-entry').click(); await page.getByRole('button', { name: '领取任务' }).waitFor(); await noOverflow(page);
      await page.getByRole('button', { name: '我的任务', exact: true }).click(); await noOverflow(page);
      assert.deepEqual(errors, []); await ctx.close();
    }
  });
  await browser.close();
  fs.writeFileSync(path.join(output, 'browser-results.json'), JSON.stringify({ baseURL, results }, null, 2) + '\n');
  console.log(`${results.filter(x=>x.passed).length}/${results.length} browser scenarios passed`);
  if (results.some(x=>!x.passed)) process.exitCode = 1;
})().catch(async error => { console.error(error); if (browser) await browser.close(); process.exitCode = 1; });

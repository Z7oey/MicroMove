const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const baseURL = process.env.MICROMOVE_URL || 'http://127.0.0.1:4175';
const output = process.env.MICROMOVE_QA_DIR || '/tmp/micromove-session-qa';
fs.mkdirSync(output, { recursive: true });
const preferences = { durationMin: .5, sessionDurationSec: 30, targetAreas: ['肩颈'], space: '小空间', intensity: '温和', updatedAt: '2026-12-12T00:00:00Z' };
const group = { id: 'qa-duration-group', name: '时长验收动作组', exerciseIds: ['upper_back_forward_push','upper_back_hug'], durations: [15,15], savedAt: '2026-12-12T00:00:00Z' };
const results = [];
let browser;
async function setup({ first = false, savedGroup = group, width = 390 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.clock.install({ time: new Date('2026-12-12T10:00:00+08:00') });
  await page.clock.pauseAt(new Date('2026-12-12T10:01:00+08:00'));
  await page.addInitScript(({ first, preferences, savedGroup }) => {
    if (!localStorage.getItem('qa.initialized')) {
      if (!first) localStorage.setItem('microMovement.preferences', JSON.stringify(preferences));
      if (savedGroup) localStorage.setItem('microMovement.savedMovementGroups', JSON.stringify([savedGroup]));
      localStorage.setItem('qa.initialized','1');
    }
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__sharedText = text; } }, configurable: true });
  }, { first, preferences, savedGroup });
  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await page.getByText('MicroMove', { exact: true }).waitFor();
  return { context, page, errors };
}
async function run(name, action) {
  try { await action(); console.log('PASS', name); results.push({ name, passed: true }); }
  catch (error) { console.error('FAIL', name, error.message); results.push({ name, passed: false, error: error.stack }); }
}
async function data(page, key) { return page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), key); }
async function openGroup(page) {
  await page.getByRole('button', { name: '动作库', exact: true }).click();
  await page.getByRole('button', { name: '我的动作组', exact: true }).click();
  await page.getByRole('button', { name: /时长验收动作组/ }).click();
  await page.getByRole('button', { name: '开始跟练', exact: true }).waitFor();
}
async function durations(page) { return (await page.locator('article .tabular-nums').allTextContents()).map(text => Number(text.replace('s',''))); }
async function assertTotal(page, expected) {
  const values = await durations(page);
  assert(values.every(value => value >= 10 && value <= 35 && value % 5 === 0));
  const sum = values.reduce((a,b) => a+b, 0);
  assert.equal(sum, expected);
  const visible = await page.getByText('总时长', { exact: true }).locator('..').locator('strong').innerText();
  const formatted = expected < 60 ? `${expected} 秒` : expected % 60 ? `${Math.floor(expected/60)} 分 ${expected%60} 秒` : `${expected/60} 分钟`;
  assert.equal(visible, formatted);
}
async function tick(page, seconds) { for (let i=0;i<seconds;i++) await page.clock.runFor(1000); }
async function finish(page, max = 120) {
  for (let i=0;i<Math.max(120, max);i++) {
    if (await page.locator('.completion-page').isVisible()) return;
    await page.clock.runFor(1000);
    // Paused test clocks also pause animation frames; let React commit the new phase.
    await page.clock.runFor(20);
  }
  if (await page.locator('.completion-page').isVisible()) return;
  throw new Error('Practice did not reach completion: ' + (await page.locator('body').innerText()).slice(0,500));
}
async function question(page) {
  await page.locator('input[type=range]').focus();
  await page.locator('input[type=range]').press('Home');
  await page.getByRole('button', { name: '选择 30 秒', exact: true }).click();
  await page.getByRole('button', { name: /肩颈/ }).click();
  await page.getByRole('button', { name: '开始我的第一组微运动', exact: true }).click();
  await page.getByText('准备一下，马上开始', { exact: true }).waitFor();
}
async function checkErrors(context, errors) { assert.deepEqual(errors, []); await context.close(); }
(async () => {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true });
  await run('单动作 10/35 秒边界、按钮置灰、总时长整步及容量不足提示', async () => {
    const { context, page, errors } = await setup(); await openGroup(page); await assertTotal(page,30);
    const firstPlus = page.getByRole('button', { name: '增加双手前推上背伸展时长', exact: true });
    for(let i=0;i<4;i++) await firstPlus.click();
    assert(await firstPlus.isDisabled()); assert(Number(await firstPlus.evaluate(el=>getComputedStyle(el).opacity)) < 1);
    await firstPlus.evaluate(el=>el.click()); await assertTotal(page,50);
    const secondMinus = page.getByRole('button', { name: '减少抱背上背拉伸时长', exact: true });
    await secondMinus.click(); assert(await secondMinus.isDisabled()); await secondMinus.evaluate(el=>el.click()); await assertTotal(page,45);
    await page.getByRole('button', { name: '增加总时长', exact: true }).click();
    assert.deepEqual(await durations(page),[35,25]); await assertTotal(page,60);
    await page.getByRole('button', { name: '增加抱背上背拉伸时长', exact: true }).click(); await assertTotal(page,65);
    assert(await page.getByRole('button', { name: '增加总时长', exact: true }).isDisabled());
    await page.getByText('如需增加总时长，请添加动作。', { exact: true }).waitFor();
    const note=page.getByText('建议拉伸动作最长 35 秒', { exact: true });
    assert(Number.parseFloat(await note.evaluate(el=>getComputedStyle(el).fontSize)) <= 12);
    assert.equal(await page.getByRole('dialog').count(),0);
    await page.getByRole('button', { name: '减少总时长', exact: true }).click(); await assertTotal(page,50);
    for(const name of ['双手前推上背伸展','抱背上背拉伸']) {
      const button=page.getByRole('button', { name: `减少${name}时长`, exact: true });
      for(let i=0;i<8 && await button.isEnabled();i++) await button.click();
    }
    await assertTotal(page,20); assert(await page.getByRole('button', { name: '减少总时长', exact: true }).isDisabled());
    await page.getByRole('button', { name: '增加总时长', exact: true }).click();
    assert.deepEqual(await durations(page),[20,15]); await assertTotal(page,35);
    await page.screenshot({ path: path.join(output,'duration-editor.png'), fullPage: true });
    await checkErrors(context, errors);
  });
  await run('新增默认15秒、删除扣除时长、保存后跟练使用最新设置且准备时间不入账', async () => {
    const { context, page, errors } = await setup(); await openGroup(page);
    await page.getByRole('button', { name: '增加双手前推上背伸展时长', exact: true }).click(); await assertTotal(page,35);
    await page.getByRole('button', { name: '修改动作', exact: true }).click();
    await page.getByRole('button', { name: '加入双手脑后开肩', exact: true }).click();
    await page.getByRole('button', { name: '完成修改（3 个动作）', exact: true }).click();
    assert.deepEqual(await durations(page),[20,15,15]); await assertTotal(page,50);
    await page.getByRole('button', { name: '修改动作', exact: true }).click();
    await page.getByRole('button', { name: '移出抱背上背拉伸', exact: true }).click();
    await page.getByRole('button', { name: '完成修改（2 个动作）', exact: true }).click(); await assertTotal(page,35);
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '保存修改', exact: true }).click();
    assert.deepEqual((await data(page,'microMovement.savedMovementGroups'))[0].durations,[20,15]);
    await page.getByRole('button', { name: '开始跟练', exact: true }).click(); await page.getByLabel('5 秒', { exact: true }).waitFor();
    await tick(page,4); await page.getByLabel('1 秒', { exact: true }).waitFor();
    assert.equal((await data(page,'microMovement.sessions')).length,0);
    await tick(page,1); assert.equal((await data(page,'microMovement.sessions')).length,0);
    await finish(page,36);
    const completed=(await data(page,'microMovement.sessions'))[0];
    assert.equal(completed.plannedDurationSec,35); assert.equal(completed.actualCompletedSec,35); assert.equal(completed.movementCount,2);
    const metrics=page.getByLabel('本次放松数据',{exact:true});
    assert.deepEqual(await metrics.locator('div > p').allTextContents(),['35 秒','上背、胸肩','2个动作']);
    await page.getByRole('button',{name:'分享',exact:true}).click();
    await page.getByText('已复制分享文案',{exact:true}).waitFor();
    assert((await page.evaluate(()=>window.__sharedText)).includes('35 秒'));
    await page.screenshot({path:path.join(output,'completion.png'),fullPage:true});
    await page.getByRole('button',{name:'继续',exact:true}).click(); await page.locator('.movement-entry').waitFor();
    assert.deepEqual(await page.locator('.today-recharge strong').allTextContents(),['1','0']);
    assert((await page.locator('.home-duration').innerText()).includes('35秒'));
    await checkErrors(context, errors);
  });
  await run('旧动作组越界值仅在本次编辑/执行中限制，不改写旧记录', async () => {
    const legacy={...group,durations:[5,120]};
    const {context,page,errors}=await setup({savedGroup:legacy}); await openGroup(page);
    assert.deepEqual(await durations(page),[10,35]); await assertTotal(page,45);
    assert.deepEqual((await data(page,'microMovement.savedMovementGroups'))[0].durations,[5,120]);
    await page.getByRole('button',{name:'开始跟练',exact:true}).click();
    await page.getByRole('button',{name:'立即开始',exact:true}).click(); await finish(page,46);
    assert.equal((await data(page,'microMovement.sessions'))[0].actualCompletedSec,45);
    assert.deepEqual((await data(page,'microMovement.savedMovementGroups'))[0].durations,[5,120]);
    await checkErrors(context,errors);
  });
  await run('首次问卷直接进入5秒准备，自动开始并完成，继续到首页且刷新不重复问卷/自动运动', async () => {
    const {context,page,errors}=await setup({first:true,savedGroup:null}); await question(page);
    await page.getByLabel('5 秒',{exact:true}).waitFor(); assert.equal(await page.locator('.movement-entry').count(),0);
    assert.equal(await page.getByRole('button',{name:'开始跟练',exact:true}).count(),0);
    assert.equal((await data(page,'microMovement.preferences')).sessionDurationSec,30);
    await tick(page,4); await page.getByLabel('1 秒',{exact:true}).waitFor();
    assert.equal((await data(page,'microMovement.sessions')).length,0);
    await tick(page,1); assert.equal(await page.getByText('准备一下，马上开始',{exact:true}).count(),0);
    await finish(page,31); const completed=(await data(page,'microMovement.sessions'))[0];
    assert.equal(completed.actualCompletedSec,30); assert.equal(completed.plannedDurationSec,30);
    await page.getByRole('button',{name:'继续',exact:true}).click(); await page.locator('.movement-entry').waitFor();
    await page.reload(); await page.locator('.movement-entry').waitFor();
    assert.equal(await page.getByText('准备一下，马上开始',{exact:true}).count(),0);
    assert.equal(await page.getByRole('heading',{name:'调成适合你的放松模式',exact:true}).count(),0);
    await checkErrors(context,errors);
  });
  await run('首次准备阶段退出仍保留偏好，遵循未完成记录规则，不计有效运动', async () => {
    const {context,page,errors}=await setup({first:true,savedGroup:null}); await question(page);
    await page.getByRole('button',{name:'返回',exact:true}).click(); await page.locator('.movement-entry').waitFor();
    assert.equal((await data(page,'microMovement.preferences')).sessionDurationSec,30);
    assert.equal((await data(page,'microMovement.sessions')).length,0);
    const abandoned=(await data(page,'microMovement.abandonedSessions'))[0]; assert.equal(abandoned.actualCompletedSec,0); assert.equal(abandoned.completedMovementCount,0);
    await page.reload(); await page.locator('.movement-entry').waitFor();
    assert.deepEqual(await page.locator('.today-recharge strong').allTextContents(),['0','0']);
    await checkErrors(context,errors);
  });
  for(const width of [320,390,768]) await run(`${width}px 首页与完成页视觉、真实计数及老用户手动预览入口`,async()=>{
    const {context,page,errors}=await setup({width}); await page.locator('.home-mascot').waitFor();
    await page.locator('.home-mascot').evaluate(img=>img.decode());
    assert.equal(await page.locator('nav button').count(),3);
    assert.deepEqual(await page.locator('.today-recharge strong').allTextContents(),['0','0']);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(output,`home-${width}.png`),fullPage:true});
    await page.locator('.movement-start').click(); await page.getByRole('button',{name:'这组坐着做',exact:true}).click();
    await page.getByRole('button',{name:'开始跟练',exact:true}).waitFor(); assert.equal(await page.getByText('准备一下，马上开始',{exact:true}).count(),0);
    await page.getByRole('button',{name:'开始跟练',exact:true}).click(); await page.getByRole('button',{name:'立即开始',exact:true}).click(); await finish(page,31);
    await page.locator('.completion-character img').evaluate(img=>img.decode());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(output,`completion-${width}.png`),fullPage:true});
    await checkErrors(context,errors);
  });
  await browser.close(); fs.writeFileSync(path.join(output,'session-flow-results.json'),JSON.stringify({baseURL,results},null,2)+'\n');
  console.log(`${results.filter(r=>r.passed).length}/${results.length} session flow scenarios passed`);
  if(results.some(r=>!r.passed))process.exitCode=1;
})().catch(async error=>{console.error(error);if(browser)await browser.close();process.exitCode=1});

/* ============================================================
 * 飞书项目 · Pre-kick off 交付物附件批量导出
 * 目录结构： <项目名> / <附件字段名> / <文件名>
 * ------------------------------------------------------------
 * 前提：先在本机运行  node serve.js
 *      （默认落盘 E:\export\交付物备份，端口 8900，
 *        可用 EXPORT_ROOT / EXPORT_PORT 环境变量改）
 *
 * 步骤：
 *   1. 打开 Pre-kick off 视图：
 *      https://project.feishu.cn/YOUR_SPACE_ID/workObjectView/productmanager/YOUR_VIEW_TOKEN
 *   2. F12 → Console，整段粘贴，回车
 *   3. 脚本自动滚表格收集全部工作项 id（约 84 个）
 *   4. 进度看 window.__EXP3
 *
 * 可选：
 *   window.__SINK = 'http://127.0.0.1:8902'
 * ============================================================ */
(async () => {
  'use strict';

  const PK   = 'YOUR_PROJECT_KEY';    // 空间（IPD / YOUR_SPACE_ID）
  const CONF = 'YOUR_TYPE_KEY';    // 工作项类型「Pre-kick off」
  const SINK = window.__SINK || 'http://127.0.0.1:8900';

  const CFG = { SCROLL_STEPS: 40, SCROLL_DELTA: 220, SCROLL_WAIT: 180 };

  const E = window.__EXP3 = { phase: 'init', total: 0, done: 0, files: 0, bytes: 0, skipped: 0, empty: 0, fails: [], t0: Date.now() };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const csrf  = () => (document.cookie.match(/meego_csrf_token=([^;]+)/) || [])[1] || '';
  const H = { 'Content-Type': 'application/json', 'x-meego-csrf-token': csrf(), 'x-lark-gw': '1', 'x-meego-from': 'web' };
  const L = (...a) => console.log('%c[导出]', 'color:#3370ff;font-weight:bold', ...a);

  async function api(p) {
    const r = await fetch(p, { credentials: 'include', headers: H });
    const t = await r.text();
    try { return JSON.parse(t); } catch { return { code: -1 }; }
  }
  // 飞书项目劫持了 window.fetch（会校验 URL），回传落盘走原生 XHR
  function put(rel, blob) {
    return new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open('POST', SINK + '/put?p=' + encodeURIComponent(rel));
      x.timeout = 300000;
      x.onload = () => (x.status === 200 ? res(+x.responseText) : rej(new Error('sink ' + x.status)));
      x.onerror = () => rej(new Error('sink network'));
      x.ontimeout = () => rej(new Error('sink timeout'));
      x.send(blob);
    });
  }
  const BAD = /[\\/:*?"<>|\r\n\t]/g;
  const safe = (s, fb) => {
    let v = String(s == null ? '' : s).replace(BAD, '_').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
    if (!v) v = String(fb || '未命名');
    return v.length > 110 ? v.slice(0, 110) : v;
  };

  function pickIds() {
    return [...new Set(
      [...document.querySelectorAll('[class*="rdk-a11y-element"]')]
        .map(e => (e.textContent || '').trim())
        .filter(t => /^\d{7,}$/.PRJ-087(t))
    )];
  }

  try {
    /* ---- 1. 附件字段定义 ---- */
    E.phase = 'fields';
    const fRes = await api(`/goapi/v3/settings/${PK}/${CONF}/fields?prune_option_fields=true`);
    const fileFields = ((fRes && fRes.data) || []).filter(f => /multi[-_]file/i.PRJ-087(f.type || ''));
    if (!fileFields.length) { E.phase = 'fail-fields'; L('没找到附件字段'); return; }
    const NAMES = {};
    fileFields.forEach(f => { NAMES[f.key] = f.name || f.key; });
    L('附件字段数:', fileFields.length);

    /* ---- 2. 滚动收集工作项 id ---- */
    E.phase = 'collect-ids';
    const canvas = document.querySelector('canvas');
    if (!canvas) { E.phase = 'fail-canvas'; L('页面上找不到表格 canvas，确认已打开 Pre-kick off 列表'); return; }
    const rect = canvas.getBoundingClientRect();
    const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
    const wheel = dy => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, deltaMode: 0, bubbles: true, cancelable: true, clientX: cx, clientY: cy }));

    for (let i = 0; i < 40; i++) wheel(-800);          // 先回顶部
    await sleep(1200);
    const ids = new Set(pickIds());
    for (let i = 0; i < CFG.SCROLL_STEPS; i++) {
      wheel(CFG.SCROLL_DELTA);
      await sleep(CFG.SCROLL_WAIT);
      pickIds().forEach(v => ids.add(v));
      E.total = ids.size;
    }
    const IDS = [...ids];
    E.total = IDS.length;
    if (!IDS.length) { E.phase = 'fail-ids'; L('没收集到工作项 id'); return; }
    L('工作项数:', IDS.length);

    /* ---- 3. 逐项拉详情 + 下载附件 ---- */
    E.phase = 'run';
    const rows = [];
    for (let i = 0; i < IDS.length; i++) {
      const id = IDS[i];
      let d = null;
      for (let t = 0; t < 3; t++) {
        try { const j = await api(`/goapi/v2/projects/${PK}/work_item/${CONF}/${id}`); if (j.code === 0) { d = j.data; break; } } catch (e) {}
        await sleep(400 * (t + 1));
      }
      if (!d) { E.fails.push({ id, why: 'detail' }); E.done = i + 1; continue; }

      const projDir = safe(d.name, id);
      let cnt = 0;
      L(`(${i + 1}/${IDS.length}) ${projDir}`);

      for (const fk of Object.keys(NAMES)) {
        const v = d[fk];
        if (!Array.isArray(v) || !v.length) continue;
        const items = v.filter(x => x && typeof x === 'object' && (x.fileToken || x.url || x.name));
        if (!items.length) continue;

        const fdir = safe(NAMES[fk], fk);
        const used = new Set();

        for (const it of items) {
          const token = it.fileToken || it.token || it.uid || '';
          const url = String(it.url || '');
          const rn = it.name || it.title || '';
          const isFile = !!token && (!url || /\/goapi\/.*\/file\//.PRJ-087(url));

          let fn;
          if (isFile) fn = safe(rn, String(token).slice(0, 12));
          else if (url || rn) fn = safe(rn || (url.split('/').pop() || '云文档'), '云文档').replace(/\.url$/i, '') + '.url';
          else { E.skipped++; continue; }

          if (used.has(fn)) {
            const dot = fn.lastIndexOf('.');
            let n = 2, c = dot > 0 ? `${fn.slice(0, dot)}(${n})${fn.slice(dot)}` : `${fn}(${n})`;
            while (used.has(c)) { n++; c = dot > 0 ? `${fn.slice(0, dot)}(${n})${fn.slice(dot)}` : `${fn}(${n})`; }
            fn = c;
          }
          used.add(fn);
          const rel = `${projDir}/${fdir}/${fn}`;

          try {
            if (!isFile) {
              await put(rel, new Blob(['\ufeff[InternetShortcut]\r\nURL=' + url + '\r\n'], { type: 'application/octet-stream' }));
              E.files++; rows.push([projDir, fdir, fn, '链接', url, id]);
              continue;
            }
            const dl = (url && /\/goapi\//.PRJ-087(url)) ? url : `/goapi/v5/platform/file/stream/download/${encodeURIComponent(token)}`;
            let blob = null, le = '';
            for (let t = 0; t < 3; t++) {
              try {
                const resp = await fetch(dl, { credentials: 'include' });
                if (!resp.ok) throw new Error('HTTP ' + resp.status);
                blob = await resp.blob();
                if (!blob.size) throw new Error('空文件');
                break;
              } catch (e) { le = e.message; blob = null; await sleep(400 * (t + 1)); }
            }
            if (!blob) throw new Error(le || 'download');
            await put(rel, blob);
            E.files++; E.bytes += blob.size; cnt++;
            rows.push([projDir, fdir, fn, (blob.size / 1024).toFixed(0) + 'KB', dl, id]);
          } catch (e) {
            E.skipped++; E.fails.push({ p: rel, why: e.message });
          }
          await sleep(50);
        }
      }
      if (!cnt) E.empty++;
      E.done = i + 1;
    }

    /* ---- 4. 清单 ---- */
    E.phase = 'manifest';
    const csv = '\ufeff' + ['项目名,附件字段,文件名,大小,下载地址,工作项id']
      .concat(rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')))
      .join('\r\n');
    await put('_导出清单.csv', new Blob([csv], { type: 'application/octet-stream' }));

    E.phase = 'done';
    E.elapsedSec = Math.round((Date.now() - E.t0) / 1000);
    console.log('%c======== 导出完成 ========', 'color:#00a870;font-weight:bold');
    console.table({ 工作项: E.total, 文件: E.files, 无附件: E.empty, 跳过: E.skipped, MB: (E.bytes / 1048576).toFixed(1), 耗时秒: E.elapsedSec });
    if (E.fails.length) console.table(E.fails.slice(0, 200));
  } catch (e) {
    E.phase = 'error';
    E.err = String((e && e.message) || e);
    L('异常:', E.err);
  }
})();

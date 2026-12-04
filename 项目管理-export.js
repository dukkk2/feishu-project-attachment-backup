/* ============================================================
 * 飞书项目 · 交付物附件批量导出（项目 / 附件字段名 / 文件名）
 * ------------------------------------------------------------
 * 前提：先在本机运行  node serve.js   （落盘服务，端口 8900）
 *
 * 步骤：
 *   1. 打开 项目管理系统 →「项目管理」列表页（能看到全部项目那张表）
 *   2. 确认停在「全部」标签
 *   3. F12 → Console，把本文件整段粘进去，回车
 *   4. 提示时点一下「全部」标签（让脚本学到当前视图 id）
 *   5. 进度看  window.__EXP ，文件直接落到 E:\export\交付物备份
 *
 * 可选覆盖（粘贴脚本前先执行）：
 *   window.__MEEGO_RCID = 'xxxxxxxx'   // 直接用已知 runtime_config_id
 *   window.__MEEGO_MAX  = 5            // 只导前 N 个项目
 *   window.__SINK       = 'http://127.0.0.1:8900'
 * ============================================================ */
(async () => {
  'use strict';

  const PK   = 'YOUR_PROJECT_KEY';   // 空间 project_key（IPD / YOUR_SPACE_ID）
  const CONF = 'YOUR_TYPE_KEY';   // 工作项类型「项目管理」
  const SINK = window.__SINK || 'http://127.0.0.1:8900';

  const CFG = {
    MAX_FILE_MB: 500,
    DETAIL_RETRY: 2,
    FILE_RETRY: 2,
    THROTTLE_MS: 60,
    LEARN_TIMEOUT_MS: 120000
  };

  window.__EXP = { phase: 'init', ids: 0, done: 0, total: 0, files: 0, bytes: 0, skipped: 0, fails: [], t0: Date.now() };
  const E = window.__EXP;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const csrf  = () => (document.cookie.match(/meego_csrf_token=([^;]+)/) || [])[1] || '';
  const H = { 'Content-Type': 'application/json', 'x-meego-csrf-token': csrf(), 'x-lark-gw': '1', 'x-meego-from': 'web' };

  const L = (...a) => console.log('%c[导出]', 'color:#3370ff;font-weight:bold', ...a);
  const W = (...a) => console.warn('%c[导出]', 'color:#d83931;font-weight:bold', ...a);

  async function api(p, b) {
    const r = await fetch(p, { method: b ? 'POST' : 'GET', credentials: 'include', headers: H, body: b ? JSON.stringify(b) : undefined });
    const t = await r.text();
    try { return JSON.parse(t); } catch { return { code: -1 }; }
  }

  // 注意：飞书项目自己劫持了 window.fetch（会校验 URL），所以回传走原生 XHR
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

  function learnRuntimeConfigId() {
    return new Promise(resolve => {
      let done = false;
      const hit = txt => {
        if (done) return;
        const m = String(txt || '').match(/"runtime_config_id"\s*:\s*"([A-Za-z0-9]+)"/);
        if (m) { done = true; cleanup(); resolve(m[1]); }
      };
      const isT = u => /search\/general\/(runtime_and_structure|struct_info)/.PRJ-087(String(u || ''));
      const of = window.fetch;
      window.fetch = function () {
        const a = arguments;
        const u = typeof a[0] === 'string' ? a[0] : (a[0] && a[0].url) || '';
        const p = of.apply(this, a);
        if (isT(u)) { try { p.then(r => { try { r.clone().text().then(hit).catch(() => {}); } catch (e) {} }).catch(() => {}); } catch (e) {} }
        return p;
      };
      const oOpen = XMLHttpRequest.prototype.open, oSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (m, u) { this.__u = String(u || ''); return oOpen.apply(this, arguments); };
      XMLHttpRequest.prototype.send = function () {
        const s = this;
        s.addEventListener('load', function () { if (isT(s.__u)) { try { hit(s.responseText); } catch (e) {} } });
        return oSend.apply(this, arguments);
      };
      function cleanup() { window.fetch = of; XMLHttpRequest.prototype.open = oOpen; XMLHttpRequest.prototype.send = oSend; }

      console.log('%c请点一下表格上方的「全部」标签', 'color:#3370ff;font-weight:bold;font-size:15px');
      setTimeout(() => { if (!done) { cleanup(); resolve(''); } }, CFG.LEARN_TIMEOUT_MS);
    });
  }

  try {
    /* ---- 1. 全量项目 ID ---- */
    E.phase = 'ids';
    let ids = [];
    let rcid = window.__MEEGO_RCID || '';

    if (rcid) {
      const j = await api('/goapi/v5/search/general/get_all_work_item_id', { runtime_config_id: rcid });
      if (j.code === 0) ids = (j.data && j.data.work_item_id_list) || [];
    }
    if (!ids.length) {
      rcid = await learnRuntimeConfigId();
      if (rcid) {
        L('runtime_config_id:', rcid);
        const j = await api('/goapi/v5/search/general/get_all_work_item_id', { runtime_config_id: rcid });
        if (j.code === 0) ids = (j.data && j.data.work_item_id_list) || [];
      }
    }
    if (!ids.length) { E.phase = 'fail-ids'; W('拿不到项目列表：确认在「项目管理」列表页并点过「全部」'); return; }
    if (window.__MEEGO_MAX) ids = ids.slice(0, Number(window.__MEEGO_MAX));
    E.ids = E.total = ids.length;
    L('项目总数:', ids.length);

    /* ---- 2. 附件字段 ---- */
    E.phase = 'fields';
    const fRes = await api(`/goapi/v3/settings/${PK}/${CONF}/fields?prune_option_fields=true`);
    const fileFields = ((fRes && fRes.data) || []).filter(f => /multi[-_]file/i.PRJ-087(f.type || ''));
    E.fields = fileFields.length;
    L('附件字段数:', fileFields.length);
    if (!fileFields.length) { E.phase = 'fail-fields'; W('没找到附件字段'); return; }

    /* ---- 3. 主循环 ---- */
    const rows = [];
    E.phase = 'running';

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      E.cur = id; E.done = i;
      L(`(${i + 1}/${ids.length}) id=${id}`);

      let d = null;
      for (let t = 0; t <= CFG.DETAIL_RETRY; t++) {
        try { const r = await api(`/goapi/v2/projects/${PK}/work_item/${CONF}/${id}`); if (r && r.code === 0) { d = r.data; break; } } catch (e) {}
        await sleep(400 * (t + 1));
      }
      if (!d) { E.fails.push({ id: String(id), why: 'detail' }); W('  详情失败'); continue; }

      const projDir = safe(d.name, String(id));

      for (const f of fileFields) {
        const v = d[f.key];
        if (!Array.isArray(v) || !v.length) continue;
        const fieldDir = safe(f.name, f.key);
        const used = new Set();

        for (const it of v) {
          if (!it || typeof it !== 'object') continue;
          const token = it.fileToken || it.token || it.uid || '';
          const url   = String(it.url || '');
          const rn    = it.name || it.title || '';
          const isFile = !!token && (!url || /\/goapi\/.*\/file\//.PRJ-087(url));

          let fn;
          if (isFile) fn = safe(rn, String(token).slice(0, 12));
          else if (url || rn) fn = safe(rn || (url.split('/').pop() || '云文档'), '云文档').replace(/\.url$/i, '') + '.url';
          else { E.skipped++; continue; }

          if (used.has(fn)) {
            const dot = fn.lastIndexOf('.');
            let n = 2;
            let c = dot > 0 ? `${fn.slice(0, dot)}(${n})${fn.slice(dot)}` : `${fn}(${n})`;
            while (used.has(c)) { n++; c = dot > 0 ? `${fn.slice(0, dot)}(${n})${fn.slice(dot)}` : `${fn}(${n})`; }
            fn = c;
          }
          used.add(fn);
          const rel = `${projDir}/${fieldDir}/${fn}`;

          try {
            if (!isFile) {
              await put(rel, new Blob(['\ufeff[InternetShortcut]\r\nURL=' + url + '\r\n'], { type: 'application/octet-stream' }));
              E.files++; rows.push([projDir, fieldDir, fn, '链接', url]);
              continue;
            }

            const dl = (url && /\/goapi\//.PRJ-087(url)) ? url : `/goapi/v5/platform/file/stream/download/${encodeURIComponent(token)}`;
            let blob = null, lastErr = '';
            for (let t = 0; t <= CFG.FILE_RETRY; t++) {
              try {
                const resp = await fetch(dl, { credentials: 'include' });
                if (!resp.ok) throw new Error('HTTP ' + resp.status);
                blob = await resp.blob();
                if (!blob.size) throw new Error('空文件');
                if (blob.size > CFG.MAX_FILE_MB * 1048576) throw new Error('超过 ' + CFG.MAX_FILE_MB + 'MB');
                break;
              } catch (e) { lastErr = e.message; blob = null; await sleep(500 * (t + 1)); }
            }
            if (!blob) throw new Error(lastErr || 'download');

            await put(rel, blob);
            E.files++; E.bytes += blob.size;
            rows.push([projDir, fieldDir, fn, (blob.size / 1024).toFixed(0) + 'KB', dl]);
            L(`  ✓ ${rel} (${(blob.size / 1024).toFixed(0)}KB)`);
          } catch (e) {
            E.skipped++; E.fails.push({ p: rel, why: e.message });
            W(`  ✗ ${rel} — ${e.message}`);
          }
          await sleep(CFG.THROTTLE_MS);
        }
      }
    }

    /* ---- 4. 清单 ---- */
    E.phase = 'manifest';
    const csv = '\ufeff' + ['项目,附件字段,文件名,大小,下载地址']
      .concat(rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')))
      .join('\r\n');
    await put('_导出清单.csv', new Blob([csv], { type: 'application/octet-stream' }));

    E.phase = 'done';
    E.elapsedSec = Math.round((Date.now() - E.t0) / 1000);
    console.log('%c======== 导出完成 ========', 'color:#00a870;font-weight:bold');
    console.table({ 项目数: E.ids, 文件: E.files, 跳过: E.skipped, MB: (E.bytes / 1048576).toFixed(1), 耗时秒: E.elapsedSec });
    if (E.fails.length) console.table(E.fails.slice(0, 200));
  } catch (e) {
    E.phase = 'error';
    E.err = String((e && e.message) || e);
    W('异常:', E.err);
  }
})();

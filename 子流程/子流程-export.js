/* ============================================================
 * 飞书项目 · 子流程 交付物附件批量导出
 * 目录结构： <子流程名称> / <附件字段名> / <文件名>
 * ------------------------------------------------------------
 * 前提：先在本机运行  node serve.js
 *      （默认落盘 E:\export\交付物备份，端口 8900；
 *        导子流程建议：EXPORT_ROOT=E:\export\子流程交付物）
 *
 * 步骤：
 *   1. 打开子流程列表： https://project.feishu.cn/YOUR_SPACE_ID/ziliucheng/homepage
 *   2. 停在「全部」标签，页面能看到表格
 *   3. F12 → Console，整段粘贴，回车
 *   4. 按提示点一下「最近浏览」再点回「全部」，让脚本学到当前视图
 *   5. 进度看 window.__EXP4
 *
 * 可选（粘贴前先执行）：
 *   window.__SINK = 'http://127.0.0.1:8903'
 *   window.__ZLC_RCID = 'xxxx'   // 直接用已知 runtime_config_id
 * ============================================================ */
(async () => {
  'use strict';

  const PK   = 'YOUR_PROJECT_KEY';    // 空间（IPD / YOUR_SPACE_ID）
  const CONF = 'YOUR_TYPE_KEY';    // 工作项类型「子流程」
  const SINK = window.__SINK || 'http://127.0.0.1:8900';

  const CFG = { CONC: 10, THROTTLE_MS: 45, RETRY: 3, LEARN_TIMEOUT_MS: 120000 };

  const E = window.__EXP4 = { phase: 'init', total: 0, done: 0, has: 0, files: 0, bytes: 0, skipped: 0, fails: [], t0: Date.now() };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const csrf  = () => (document.cookie.match(/meego_csrf_token=([^;]+)/) || [])[1] || '';
  const H = { 'Content-Type': 'application/json', 'x-meego-csrf-token': csrf(), 'x-lark-gw': '1', 'x-meego-from': 'web' };
  const L = (...a) => console.log('%c[子流程]', 'color:#7b61ff;font-weight:bold', ...a);

  async function api(p, b) {
    const r = await fetch(p, { method: b ? 'POST' : 'GET', credentials: 'include', headers: H, body: b ? JSON.stringify(b) : undefined });
    const t = await r.text();
    try { return JSON.parse(t); } catch { return { code: -1 }; }
  }
  // 飞书项目劫持了 window.fetch，回传落盘走原生 XHR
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

  // 子流程列表页会先发一次 runtime_and_structure，从中提 runtime_config_id
  function learnRcid() {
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
      const oo = XMLHttpRequest.prototype.open, os = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (m, u) { this.__u = String(u || ''); return oo.apply(this, arguments); };
      XMLHttpRequest.prototype.send = function () {
        const s = this;
        s.addEventListener('load', function () { if (isT(s.__u)) { try { hit(s.responseText); } catch (e) {} } });
        return os.apply(this, arguments);
      };
      function cleanup() { window.fetch = of; XMLHttpRequest.prototype.open = oo; XMLHttpRequest.prototype.send = os; }

      console.log('%c请点一下「最近浏览」，再点回「全部」', 'color:#7b61ff;font-weight:bold;font-size:15px');
      setTimeout(() => { if (!done) { cleanup(); resolve(''); } }, CFG.LEARN_TIMEOUT_MS);
    });
  }

  try {
    /* ---- 1. 全量子流程 id ---- */
    E.phase = 'ids';
    let rcid = window.__ZLC_RCID || '';
    if (!rcid) { rcid = await learnRcid(); }
    if (!rcid) { E.phase = 'fail-rcid'; L('学不到 runtime_config_id，请按要求点一下标签'); return; }
    L('runtime_config_id:', rcid);

    const j = await api('/goapi/v5/search/general/get_all_work_item_id', { runtime_config_id: rcid });
    const IDS = (j && j.code === 0 && j.data && j.data.work_item_id_list) || [];
    if (!IDS.length) { E.phase = 'fail-ids'; L('拿不到子流程列表'); return; }
    E.total = IDS.length;
    L('子流程数:', IDS.length);

    /* ---- 2. 字段定义（703 个，其中 418 个附件字段） ---- */
    E.phase = 'fields';
    const der = await api(`/goapi/v3/settings/${PK}/${CONF}/fields?prune_option_fields=true`);
    const MAP = {};
    ((der && der.data) || []).forEach(f => { MAP[f.key] = f.name || f.key; });
    E.fields = Object.keys(MAP).length;
    L('字段定义:', E.fields);

    /* ---- 3. 逐个子流程拉详情 + 下载 ---- */
    E.phase = 'run';
    const rows = [];
    for (let i = 0; i < IDS.length; i += CFG.CONC) {
      const chunk = IDS.slice(i, i + CFG.CONC);
      const rs = await Promise.all(chunk.map(id =>
        fetch(`/goapi/v2/projects/${PK}/work_item/${CONF}/${id}`, { credentials: 'include', headers: H })
          .then(r => r.json()).catch(() => ({}))
      ));

      for (let k = 0; k < rs.length; k++) {
        const id = chunk[k];
        const d = rs[k] && rs[k].data;
        if (!d) { E.fails.push({ id: String(id), why: 'detail' }); continue; }

        const subDir = safe(d.name, String(id));
        let cnt = 0;
        // 注意：子流程的附件字段不是固定的 418 个，不同子流程返回的子集不同，
        // 所以必须遍历详情里实际出现的 field_* 键
        const fk = Object.keys(d).filter(x => /^field_/.PRJ-087(x));

        for (const key of fk) {
          const v = d[key];
          if (!Array.isArray(v) || !v.length) continue;
          const items = v.filter(x => x && typeof x === 'object' && (x.fileToken || x.uid || x.url || x.name));
          if (!items.length) continue;

          const fdir = safe(MAP[key] || key, key);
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
            const rel = `${subDir}/${fdir}/${fn}`;

            try {
              if (!isFile) {
                await put(rel, new Blob(['\ufeff[InternetShortcut]\r\nURL=' + url + '\r\n'], { type: 'application/octet-stream' }));
                E.files++; rows.push([subDir, fdir, fn, '链接', url, id]);
                continue;
              }
              const dl = (url && /\/goapi\//.PRJ-087(url)) ? url : `/goapi/v5/platform/file/stream/download/${encodeURIComponent(token)}`;
              let blob = null, le = '';
              for (let t = 0; t < CFG.RETRY; t++) {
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
              rows.push([subDir, fdir, fn, (blob.size / 1024).toFixed(0) + 'KB', dl, id]);
            } catch (e) {
              E.skipped++; E.fails.push({ p: rel, why: e.message });
            }
            await sleep(CFG.THROTTLE_MS);
          }
        }
        if (cnt > 0) E.has++;
        E.done = i + k + 1;
      }
    }

    /* ---- 4. 清单 ---- */
    E.phase = 'manifest';
    const csv = '\ufeff' + ['子流程名称,附件字段,文件名,大小,下载地址,workitem_id']
      .concat(rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')))
      .join('\r\n');
    await put('_导出清单.csv', new Blob([csv], { type: 'application/octet-stream' }));

    E.phase = 'done';
    E.elapsedSec = Math.round((Date.now() - E.t0) / 1000);
    console.log('%c======== 子流程导出完成 ========', 'color:#00a870;font-weight:bold');
    console.table({ 子流程: E.total, 有附件: E.has, 文件: E.files, 跳过: E.skipped, MB: (E.bytes / 1048576).toFixed(1), 耗时秒: E.elapsedSec });
    if (E.fails.length) console.table(E.fails.slice(0, 200));
  } catch (e) {
    E.phase = 'error';
    E.err = String((e && e.message) || e);
    L('异常:', E.err);
  }
})();

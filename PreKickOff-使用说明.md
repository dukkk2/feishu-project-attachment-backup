# 飞书项目 · Pre-kick off 交付物附件备份

## 备份结果

| 项 | 值 |
|---|---|
| 落盘位置 | `E:\export\PreKickOff交付物` |
| 目录结构 | `<项目名>\<附件字段名>\<原文件名>` |
| 视图地址 | `https://project.feishu.cn/YOUR_SPACE_ID/workObjectView/productmanager/YOUR_VIEW_TOKEN?scope=workspaces&node=YOUR_NODE_ID` |
| 工作项（条件视图内） | 84 个 |
| 实际产出目录 | 68 个（含附件的；其余附件字段全空） |
| 文件总数 | 381 个 |
| 总大小 | 约 1.2 GB |
| 失败 | 0 |
| 耗时 | 约 12 分钟 |

清单：`E:\export\PreKickOff交付物\_导出清单.csv`
（列：项目名 / 附件字段 / 文件名 / 大小 / 下载地址 / 工作项id）

附件最多的项目：`PRJ-085` 25 个、`PRJ-039` 21 个、`PRJ-080` 21 个、`PRJ-029` 19 个、`PRJ-030` 19 个、`PRJ-033` 17 个。

## 重新导出

```cmd
node E:\export\_脚本\serve.js
set EXPORT_ROOT=E:\export\PreKickOff交付物
node E:\export\_脚本\serve.js
```

然后打开上面那个 Pre-kick off 视图 → F12 Console → 粘贴 `E:\export\_脚本\PreKickOff-export.js` → 回车。
进度看 `window.__EXP3`（`phase`: collect-ids → run → manifest → done）。

## 和「项目管理」导出的区别

| | 项目管理 | Pre-kick off |
|---|---|---|
| 落盘位置 | `E:\export\交付物备份` | `E:\export\PreKickOff交付物` |
| 工作项类型 key | `YOUR_TYPE_KEY` | `YOUR_TYPE_KEY` |
| 附件字段数 | 145 | 54 |
| 项目获取方式 | `get_all_work_item_id`（全量） | 滚动列表抓 a11y 层的 id（视图是条件视图，接口只返回前 125 条） |
| 脚本 | `export.js` | `PreKickOff-export.js` |

## 已知说明

- Pre-kick off 是**条件视图**，`get_all_work_item_id` 对该视图只返回前 125 条，因此改用滚动表格 + 读取 a11y 覆盖层里的「工作项id」列来收集，实测收全 84 条。
- 有个项目名字就叫 `0`（测试数据，工作项 id `WI-00024`），目录名会是 `0`，不是脚本出错。
- 同名文件会被自动加 `(2)`、`(3)` 后缀，不覆盖。

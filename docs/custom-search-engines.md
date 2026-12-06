## Context

LinkDeck 新标签页只能在浏览器默认引擎与四个内置引擎之间切换。用户需要把常用站点的搜索加入同一个下拉框，例如使用 `https://zh.wikipedia.org/w/index.php?search=%s` 搜索维基百科。

## 实施方案

在搜索框左侧下拉框加入「管理自定义搜索引擎」。管理弹窗复用共享 `Modal`、表单字段和按钮样式。现有引擎在上方，自定义引擎紧随其后；弹窗内名称和网址纵向排列，已添加的条目提供编辑与删除。新增后直接选中，删除当前引擎时回到浏览器默认引擎。

沿用 `types.ts` 中的搜索设置键。没有自定义引擎时仍保存内置引擎字符串；有自定义引擎时把当前选择与列表保存在同一设置项中，由 GitHub 一起同步。已有设置文件可以直接读取。

```text
保存 → 校验名称、HTTP(S) 网址和 %s → 保存选择与列表
提交 → 优先处理选中的网址或收藏建议
     → 网页搜索使用当前引擎，将编码后的关键词替换到 %s
     → 复用当前页或后台标签页导航
```

选用自定义引擎时继续显示本地收藏联想。自定义站点只在提交网页搜索时收到关键词。

```text
packages/new-tab/src/
  SearchEngineModal.tsx    管理自定义引擎
  NewTabPage.tsx           下拉框、当前引擎与搜索建议
  preferences.ts           读取、保存、订阅与校验
  search.ts                生成搜索地址和执行导航
  types.ts                 搜索设置类型
  styles.css               弹窗列表与长名称布局
packages/github-sync/src/
  settings-sync.ts         复用搜索设置规范化和现有白名单
```

复用 `preferences.ts` 的搜索设置存储和订阅，`search.ts` 中的 `buildSuggestions`、`runWebSearch` 与 `openDestinationUrl`，以及 `packages/ui/src/Modal.tsx` 的弹窗。更新 README 和商店隐私说明中的同步范围与关键词发送时机。

## 验证

运行 `pnpm check`。加载 `dist/` 中的扩展，在新标签页新增、编辑和删除引擎。输入带中文、空格和 `&` 的关键词，分别验证 Enter 与 ⌘/Ctrl+Enter；确认刷新后保留设置、网址直达和收藏联想仍可用。用 GitHub 同步测试验证新增配置可以往返、旧设置可读。

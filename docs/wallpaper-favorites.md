## Context

新标签页切换壁纸后缺少找回喜欢图片的入口。在背景设置中支持收藏 Bing 和本地图片、重新应用和取消收藏。

## 实施

```text
packages/new-tab/src/
  BackgroundModal.tsx   收藏及选用入口
  preferences.ts       复用 normalizeNewTabBackground 校验已存背景
  types.ts             增加固定 Bing 图片类型
  NewTabPage.tsx        显示固定图片与出处
  wallpaperFavorites.ts 本机图片收藏库
packages/github-sync/src/settings-sync.ts  排除本机壁纸
```

伪代码：当前是每日 Bing → 保存当张元数据；当前是本地图片 → 保存图片；应用收藏 → 复用 NewTabPage 的 handleBackgroundChange；取消收藏 → 只删除收藏记录。

## 验证

运行 pnpm check。在 Chrome 加载构建产物，收藏图片、切换背景、重开新标签页后重新应用，再取消收藏并确认当前背景保留。

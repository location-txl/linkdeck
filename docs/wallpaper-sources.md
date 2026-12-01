## Context｜背景

LinkDeck 新标签页已有 Bing 每日壁纸、内置背景和本地上传。增加 Wallhaven 在线选图和 Unsplash 精选照片，让用户能在背景设置中直接选用、收藏和重新应用。

## 实施方案

沿用现有背景设置弹窗、按钮和纯 CSS。Wallhaven 由用户点击后申请 `wallhaven.cc` 权限，通过官方 API 获取 SFW 横图，展示一批缩略图供选择或换一批。保存图片地址和来源标识。Unsplash 在扩展内附带三张按官网照片许可选出的图片，附摄影师及原图链接，支持离线使用。两种来源的固定背景和壁纸收藏都保存在本机。

```text
packages/new-tab/src/
├── BackgroundModal.tsx    背景设置和收藏
├── WallpaperPicker.tsx    来源按钮、选图和换一批
├── wallpaperSources.ts    精选清单、Wallhaven 请求和固定图片校验
├── NewTabPage.tsx         背景显示和图片署名
├── preferences.ts         背景读写
└── wallpaperFavorites.ts 本机收藏
public/wallpapers/unsplash/   精选图片
```

沿用 `preferences.ts` 的 `normalizeNewTabBackground`、`setNewTabBackground` 和 `wallpaperFavorites.ts` 的 `openWallpaperFavorites`、`favoriteId`。在 `packages/github-sync/src/settings-sync.ts` 的 `isLocalBackground` 排除两个来源的固定图片。更新 `public/manifest.json` 的图片域名以及 README 和商店隐私文案。

```text
点击 Unsplash → 显示本地精选
点击 Wallhaven 或换一批 → 用户授权 → 请求 SFW 横图 → 显示缩略图
点击图片 → 应用固定壁纸 → 保存当前浏览器 → 显示来源
点击收藏 → 写入已有 IndexedDB 收藏库 → 可重新应用
```

## 验证

运行 `pnpm check`。加载构建后的 Chrome/Edge 扩展，从新标签页打开背景设置，检查两个来源的显示、切换、署名、收藏及刷新后恢复。核对 Wallhaven 在点击前不请求接口，拒绝授权后旧背景仍可用，Unsplash 在离线时可选。验证已有 Bing、渐变、本地上传和 GitHub 设置同步。

Wallhaven 原图加载失败时保留当前背景。已保存的原图在打开新标签页时不可用，则显示默认渐变并提示重新选择。列表请求超时后可以重试，已显示的图片仍可选用。

## 回退说明

回退到加入壁纸来源之前的版本时，如果当前使用 Wallhaven 或 Unsplash 壁纸，旧版会显示默认背景。两种来源已收藏的记录仍留在本机，旧版无法正确显示或删除。计划回退时，可先在新版背景设置中取消收藏这两种壁纸，再切换到其他背景。

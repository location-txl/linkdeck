## Context

换浏览器后需要重新配置 LinkDeck。绑定私有仓库后，收藏继续写入原文件，用户设置单独写入同一分支的 linkdeck-settings.json。浏览器授权逐台授予，本地图片、运行记录、临时筛选状态和凭据留在设备上。

## 实施

复用 packages/github-sync/src/repository-api.ts 的私库校验、文件编码和 SHA 条件更新，以及各功能 preferences.ts 和 rules.ts 的设置校验。首次连接按设置项合并，双方都配置过的项目采用仓库值。此后按上次成功快照比较，每个功能的规则列表与开关作为一项。

    packages/github-sync/src/
      repository-api.ts   共享文件传输
      settings-sync.ts    设置清单、快照、合并
      sync-service.ts     绑定、同步、冲突处理
      background.ts       监听设置变更
    docs/store-listing.md  同步范围与隐私说明

    读私库 → 同步收藏 → 读取设置文件和本机设置
    无文件 → 初始化设置文件
    有文件 → 逐项比较基线 → 两端改同项则等待用户选择
    写入有变化的文件 → 应用设置 → 保存基线

## 验证

运行 pnpm check，覆盖旧仓库升级、独立修改、冲突、机密和本地图片排除。用隔离的浏览器配置加载扩展，检查后台触发、设置落地和授权边界。

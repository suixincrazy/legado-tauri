# 阅读 · Legado Tauri

以 [Legado](https://github.com/LegadoTeam/legado) 的经典界面为基准，采用 [legado-with-MD3](https://github.com/HapeLee/legado-with-MD3) 的阅读记录、智能分组、书籍备注和平板适配思路，用 Tauri 2、Rust、React、TypeScript 编写的 Android / iOS（iPhone 与 iPad）阅读应用。

新版采用自己的数据模型；需要继承旧书库时，通过独立的数据转换迁入。原版存储格式、双向导出恢复及字段逐项兼容不作为新版功能目标。

## 版本与近期更新

当前发布版本：[legado_app_3.26120409](https://github.com/suixincrazy/legado-tauri/releases/tag/legado_app_3.26120409)。支持构建 Android `armeabi-v7a`、`arm64-v8a`，以及 iOS arm64（iPhone 与 iPad）；另提供用于测试的 Android `x86_64` 包。

当前构建版本为 `legado_app_3.27010207`。Tauri 包版本 `3.27.116`，Android versionCode 和 iOS build number 均为 `27010207`。

- [27010207 · 正文与标题全局下划线](docs/VALIDATION.md#正文与标题全局下划线)：阅读时打开“界面 → 下划线”，选择六种线型之一，再分别设置正文和标题是否画线。粗细、距离和颜色可调，默认跟随文字颜色。

- [27010206 · TXT 目录规则独立分卷正则](docs/VALIDATION.md#txt-目录规则独立分卷正则)：打开“我的 → TXT目录规则”，添加规则时点“填入分卷示例”，再点“测试”预览卷名和章节。卷名下的文字会保留成同名章节，翻章时直接读到正文。

- [27010205 · 重启后恢复书架分组](docs/VALIDATION.md#重启后恢复书架分组)：使用顶部标签时，重启会回到上次选中的分组。改名、调整顺序都能找到原组；筛选时临时查看隐藏组不改变这个选择。

- [27010204 · 书架列表显示更多信息](docs/VALIDATION.md#书架列表显示更多信息)：在“书架 → 更多选项 → 书架布局”中选择“列表”，关闭“显示更多信息”即可收起最新章、更新时间、标签和简介，保留作者、当前章和阅读进度。重新开启后，各项恢复原来的选择。

- [27010203 · 书架列表精简详情](docs/VALIDATION.md#书架列表精简详情)：在“书架 → 更多选项 → 书架布局”中选择“列表”，开启“精简详情”后，书名下只显示作者和未读章数。封面宽度可单独调整，关闭后恢复原来的详情。

- [27010202 · 书架显示更多分组按钮](docs/VALIDATION.md#书架显示更多分组按钮)：使用顶部标签时，在“书架 → 更多选项 → 书架布局”开启“显示更多分组按钮”，可从列表直接切换分组。展开书架筛选后，还能临时查看隐藏的分组。

- [27010201 · 书架搜索按钮优先打开搜索页面](docs/VALIDATION.md#书架搜索按钮优先打开搜索页面)：默认点放大镜打开搜索页，长按筛选当前书架，再次长按收起。在“书架 → 更多选项 → 书架布局”中关闭“搜索按钮优先打开搜索页面”，即可互换点击和长按的操作。

- [27010109 · 书架显示上次更新时间](docs/VALIDATION.md#书架显示上次更新时间)：在“书架 → 更多选项 → 书架布局”中开启后，在线书的普通和紧凑列表会显示“3分钟前”等提示。没有新增章节时，复查目录会保留原来的时间。

- [27010108 · 书架显示新章节更新标志](docs/VALIDATION.md#书架显示新章节更新标志)：目录增加章节后，未读数字前会出现更新图标。阅读或朗读该书并保存进度后，图标消失，数字仍按剩余章数显示。只想看数字，可在“书架 → 更多选项 → 书架布局”关闭“显示新章节更新标志”。

- [27010107 · 书架更新数量限制](docs/VALIDATION.md#书架更新数量限制)：在“书架 → 更多选项 → 书架布局”中设置每次检查前几本书。菜单更新目录和下拉刷新都按当前列表顺序检查，跳过的书也计入上限。设为 0 恢复无限制。

- [27010106 · 书架显示等待更新数量](docs/VALIDATION.md#书架显示等待更新数量)：在“书架 → 更多选项 → 书架布局”中开启“显示等待更新数量”。更新目录时，书架顶部会显示还剩几本，包括正在处理的书。全部处理完后数字自动消失。

- [27010105 · 书架文件夹的分组书籍数量](docs/VALIDATION.md#书架文件夹的分组书籍数量)：在“书架布局”中把“分组样式”设为“文件夹”，即可关闭默认开启的“显示分组书籍数量”。筛选时只统计匹配的书，横排预览张数不影响本数。

更早的更新和各平台测试结果见[验证记录](docs/VALIDATION.md)。

## 功能

- TXT（UTF-8 / UTF-16 / GB18030）和文字 EPUB 导入、目录及阅读进度；可摘录当前可见正文或选文，编辑书签原文与摘要，按字符位置跳转，按单书或全部导出 JSON / Markdown。未入架书签也能在全局页编辑和导出；移书后保留，重新加入同名同作者的书时再关联。
- 书架普通/紧凑列表、2～6列网格、六种排序、顶部续读与在架统计、目录更新数量限制和剩余本数、上次更新时间、快速滚动条、进度、未读角标与新章节更新标志，可选阅读状态分组，用户标签、书源分类和整书字数的显示、配色与筛选，备注、阅读时间轴。
- 标准 Legado 文字书源 JSON 导入；搜索历史/范围/分页/去重、发现页快速滚动、展开分类与脚本控件、目录更新、章节缓存。
- 内置 26 条 TXT 目录规则，支持编辑、导入导出、卷章预览和重新分章。书籍详情可换源并迁移进度和书签。
- CSS / XPath / JSONPath、基本替换与 GET/POST 网络请求。
- QuickJS 执行 `@js:`、`<js>`、`jsLib`、`mainJs`，支持同步书源网络调用、变量、Cookie、摘要与 AES/DES 解密。
- Android 通过原生 JVM 桥调用 Jsoup、Hutool、Java 加密等库；支持独立书源登录窗口、验证码输入和网页脚本提取。
- 书源分组、筛选排序、批量启禁用、置顶底、导入预览、冲突合并、订阅更新、规则编辑与校验。
- 动态登录表单、网页账号登录、登录请求头、`loginCheckJs`；书源状态、管理设置与订阅随备份保存。
- 滚动/左右翻页、字号、行距、段距、字体、正文与标题下划线、纸张/白色/护眼/夜间主题。
- 已缓存正文的逐次字面搜索，保留阅读简繁和分段设置；可独立开启搜索替换，默认关闭并记忆选择。全局／向上／向下范围、命中摘录、精确跳转及临时高亮；逐章停止，最多显示 1,000 处。
- 11 英寸 iPad 竖屏、横屏双页、分屏窄窗口、安全区布局；键盘和手柄翻页。
- RSS / Atom 订阅，本地/WebDAV ZIP 备份恢复、内容选择与恢复忽略、前台自动备份、原版 2.x/3.x 备份读取、备份帮助与日志、进度同步与本地书自动上传/恢复。
- 原版备份中的共享排版、细体、日夜颜色、主题/书架设置、固化封面、归档背景及封面字体恢复；包含官方内置阅读背景。
- 多类型规则订阅备份往返、ID 合并及旧副本升级恢复；独立规则订阅列表支持新增、编辑、排序，书源、RSS 规则源和替换规则支持手动预览导入。

兼容边界和上游固定提交见 [审查报告](docs/UPSTREAM_REVIEW.md)。Android 已支持 Java 扩展调用；iOS 使用常用 Java API 兼容层，无法执行任意 JVM/Android 类，已接入独立 WKWebView 书源验证窗口，尚未实机验收。复杂图文 EPUB、漫画等仍未完整移植；WebDAV 与 LAN 已实现，跨设备验收待完成，不能承诺所有上游书源均可用。

## 开发与验证

需要 Node.js 22+、Rust stable。Android 需要 JDK 21、Android SDK 36、NDK 27.2.12479018。iOS 需要 macOS、Xcode 与 xcodegen。

```sh
npm ci
npm test
npm run build
npm run dev
```

Android：

```sh
rustup target add armv7-linux-androideabi aarch64-linux-android x86_64-linux-android
npm run tauri -- android init --ci
node scripts/prepare-mobile.mjs
npm run tauri -- android build --target armv7 aarch64 x86_64 --split-per-abi --apk
```

设置 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME`，并将 Cargo 加入 PATH。生成的 Android 工程不提交，以初始化脚本和锁文件复现。正式打包需配置 `ANDROID_KEYSTORE_PATH`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`；本地调试可加 `--debug`。GitHub Release 使用保存在仓库 Secrets 的固定密钥签名，支持后续覆盖更新。签名私钥不进入源码。

macOS / iOS：

```sh
brew install xcodegen
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
npm run tauri -- ios init --ci
node scripts/prepare-ios.mjs
npm run tauri -- ios build --debug --target aarch64-sim
```

上述模拟器命令适用于 Apple Silicon Mac。设备包使用 `npm run tauri -- ios build --target aarch64 --no-sign`。GitHub Actions 构建签名 Android APK、iOS 设备无签名 IPA 与 Xcode 工程；设备 IPA 的安装需要 Apple 开发者签名或用户的侧载签名。编译与测试的实际结果见 [验证记录](docs/VALIDATION.md)。

## 数据与许可

数据默认保存在设备本地。卸载应用可能清除书库，请通过“我的 → 备份与恢复”导出。本项目不预置第三方书源或网络书籍。

GPL-3.0-or-later，参见 [LICENSE](LICENSE)。感谢 Legado、Legado with MD3 与所使用的开源依赖。

## 全面迁移进度

原版图标、启动欢迎页、默认棕红主题与页面结构正在迁移；前端仍有明确差异。全量菜单、设置、XML/Compose 页面、脚本接口、发布记录清单见 [审查矩阵](docs/audit/COVERAGE.md)。未验收的功能不会标记为完整兼容。资源出处见 [THIRD_PARTY_ASSETS.md](THIRD_PARTY_ASSETS.md)。

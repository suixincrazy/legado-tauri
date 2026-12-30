# 阅读 · Legado Tauri

以 [Legado](https://github.com/LegadoTeam/legado) 的经典界面为基准，采用 [legado-with-MD3](https://github.com/HapeLee/legado-with-MD3) 的阅读记录、智能分组、书籍备注和平板适配思路，用 Tauri 2、Rust、React、TypeScript 编写的 Android / iOS（iPhone 与 iPad）阅读应用。

新版采用自己的数据模型；需要继承旧书库时，通过独立的数据转换迁入。原版存储格式、双向导出恢复及字段逐项兼容不作为新版功能目标。

## 版本与近期更新

当前发布版本：[legado_app_3.26120409](https://github.com/suixincrazy/legado-tauri/releases/tag/legado_app_3.26120409)。支持构建 Android `armeabi-v7a`、`arm64-v8a`，以及 iOS arm64（iPhone 与 iPad）；另提供用于测试的 Android `x86_64` 包。

当前草稿构建版本为 `legado_app_3.26123004`。Tauri 包版本 `3.26.1230`，Android versionCode 和 iOS build number 均为 `26123004`。

- [26123004 · 导航动画](docs/VALIDATION.md#导航动画)：在“我的 → 主题设置 → 导航动画”选择默认、Miuix 或缩放。打开全屏功能页和返回时生效。重启后保留选择，也可随新版主题设置备份和恢复。开启系统减弱动态效果或墨水屏模式时直接切换。

- [26123003 · 显示导航栏](docs/VALIDATION.md#显示导航栏)：在“我的 → 主题设置”关闭底栏，仍可左右滑动切页。也可用左上角菜单选择可见入口，回到“我的”重新显示。

- [26123002 · 主界面滑动切页](docs/VALIDATION.md#主界面滑动切页)：在内容区向左滑到下一页，向右滑回上一页。书架优先切换可见分组，滑到分组边界后再切底栏入口。文件夹首页可直接切页，横排封面区仍可独立滚动。

- [26123001 · 底栏图集](docs/VALIDATION.md#底栏图集)：在“我的 → 主题设置 → 底栏图集”导入 ZIP，预览并分配四个入口的图标。点按切换图集，长按可编辑、导出、分享或删除。原有个人图标会保留。

- [26122810 · 导航栏图标](docs/VALIDATION.md#导航栏图标)：在“我的 → 主界面设置 → 导航栏图标”给每个入口分别选择未选中和已选中图片。点已有图标可更换或删除。只选一张时，两种状态共用；移动或隐藏入口会保留图片。

- [26122809 · 导航栏标签显示方式](docs/VALIDATION.md#导航栏标签显示方式)：在“我的 → 主界面设置”选择“常驻”，可以在每个底栏图标下看到入口名称。“自动”和“选中时显示”只标出当前页，默认的“不显示”保留纯图标底栏。

- [26122808 · 底栏顺序](docs/VALIDATION.md#底栏顺序)：在“我的 → 主界面设置 → 底栏顺序”拖动手柄或点按箭头，即可调整四个入口的位置。隐藏入口后再显示，顺序会保留。“恢复默认顺序”不会更改启动页和显示开关。
- [26122807 · 自动跳转最近阅读](docs/VALIDATION.md#自动跳转最近阅读)：在“我的 → 主界面设置”开启“自动跳转最近阅读”。下次启动时直接回到上次读到的章节和位置。退出后回到所选启动页，切换主题不会重新打开阅读页。开关默认关闭，独立于书架顶部的“最近阅读”。
- [26122806 · 发现页快速滚动条](docs/VALIDATION.md#发现页快速滚动条)：在“我的 → 主界面设置”开启“发现页显示快速滚动条”。滑动发现页后，拖动右侧滑块或轻点轨道即可快速定位。即使只剩一个书源，展开的分类超过一屏也能快滚。此开关默认关闭，与书架开关互不影响。
- [26122805 · 书架快速滚动条](docs/VALIDATION.md#书架快速滚动条)：在“书架 → 更多选项 → 书架布局”开启“显示快速滚动条”。滑动长书架后，拖动右侧滑块或轻点轨道即可跳到相应位置。筛选结果能在一屏内显示时，书架回到顶部，滚动条隐藏。该选项默认关闭。
- [26122804 · 书架顶部最近阅读](docs/VALIDATION.md#书架顶部最近阅读)：在“书架 → 更多选项 → 书架布局”开启“最近阅读”。点顶部的“继续阅读”回到上次读到的位置，长按查看详情。切换分组或筛选书架不影响续读，移出这本书后会自动改选。单独开启“书架统计”可查看全架总数和已有阅读位置的本数。两个开关默认关闭。
- [26122803 · 书架自定义标签颜色](docs/VALIDATION.md#书架自定义标签颜色)：在“书架 → 更多选项 → 书架布局”依次开启“显示标签”和“自定义标签颜色”，进入“管理标签颜色”。点星光图标按主题生成八组颜色，或点加号逐个添加，点击色块可改色。点“确定”保存，每本书按可见标签顺序循环用色。关闭开关会保留配色。
- [26122802 · 书架标签显示内容](docs/VALIDATION.md#书架标签显示内容)：在“书架 → 更多选项 → 书架布局”开启“显示标签”，点“标签显示内容”可分别选择用户标签、书源分类和字数。隐藏的标签仍能在书架中搜索。长按书卡进入“书籍详情 → 编辑书籍信息”，用逗号或换行分隔用户标签，书籍备注单独保存。
- [26122801 · 更新详情和目录](docs/VALIDATION.md#书架管理更新详情和目录)：在“书架 → 更多选项 → 书架管理”中筛选并勾选书籍，点“更新详情和目录”。确认后只更新当前可见、已勾选且允许更新的网络书，包括未读书。不会预下载正文，中途停止会保留已完成的更新。
- [26122702 · 恢复书源封面](docs/VALIDATION.md#书架管理恢复书源封面)：在“书架 → 更多选项 → 书架管理”勾选书籍，点“恢复书源封面”。确认后同时清除自定义封面和本地副本，显示当前书源的原图。若只想删掉本地副本，请选“恢复网络封面”。
- [26122701 · 恢复网络封面](docs/VALIDATION.md#书架管理恢复网络封面)：在“书架管理”里勾选书籍，点“恢复网络封面”，核对数量后确认。只清除当前筛选结果中所选书籍的本地副本，保留自定义封面。
- [26122601 · 保存网络封面到本地](docs/VALIDATION.md#书架管理保存网络封面到本地)：在“书架 → 更多选项 → 书架管理”中勾选书籍，点“保存网络封面到本地”。只处理筛选后可见的勾选项。保存后可离线查看封面，中途停止会保留已保存的图片。
- [26121501 · 批量换源](docs/VALIDATION.md#书架管理批量换源)：在书架管理中搜索目标书源，设置换源间隔。换源后保留阅读位置、书签、备注和分组。

更早的更新和各平台测试结果见[验证记录](docs/VALIDATION.md)。

## 功能

- TXT（UTF-8 / UTF-16 / GB18030）和文字 EPUB 导入、目录及阅读进度；可摘录当前可见正文或选文，编辑书签原文与摘要，按字符位置跳转，按单书或全部导出 JSON / Markdown。未入架书签也能在全局页编辑和导出；移书后保留，重新加入同名同作者的书时再关联。
- 书架普通/紧凑列表、2～6列网格、六种排序、顶部续读与在架统计、快速滚动条、进度/未读角标，可选阅读状态分组，用户标签、书源分类和整书字数的显示、配色与筛选，备注、阅读时间轴。
- 标准 Legado 文字书源 JSON 导入；搜索历史/范围/分页/去重、发现页快速滚动、展开分类与脚本控件、目录更新、章节缓存。
- 原版TXT目录规则库、规则管理/导入导出/测试/重分章；书籍详情、换源与进度书签映射。
- CSS / XPath / JSONPath、基本替换与 GET/POST 网络请求。
- QuickJS 执行 `@js:`、`<js>`、`jsLib`、`mainJs`，支持同步书源网络调用、变量、Cookie、摘要与 AES/DES 解密。
- Android 通过原生 JVM 桥调用 Jsoup、Hutool、Java 加密等库；支持独立书源登录窗口、验证码输入和网页脚本提取。
- 书源分组、筛选排序、批量启禁用、置顶底、导入预览、冲突合并、订阅更新、规则编辑与校验。
- 动态登录表单、网页账号登录、登录请求头、`loginCheckJs`；书源状态、管理设置与订阅随备份保存。
- 滚动/左右翻页、字号、行距、段距、字体、纸张/白色/护眼/夜间主题。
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

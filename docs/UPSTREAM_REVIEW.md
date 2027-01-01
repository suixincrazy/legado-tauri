# 上游审查与实现取舍

## 最新迁移与全域复核

构建 27010104。经典版的[普通列表](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list.xml#L68-L102)、[紧凑列表](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list2.xml#L68-L101)和[文件夹](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list_group.xml#L64-L94)区分标题与摘要文字颜色。固定 MD3 在[书架布局](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L400-L441)中提供[日间和夜间卡片背景颜色](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/res/values-zh-rCN/strings.xml#L2672-L2673)，两项[默认跟随主题](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L48-L49)。[两个入口](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L729-L746)共用带重置和确认操作的[选色面板](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/widget/components/dialog/ColorPickerSheet.kt#L68-L119)。[列表书籍](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L203-L220)按明暗模式选色，[组合封面文件夹](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L541-L591)复用列表卡片，[横排预览](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L605-L624)按整个文件夹着色。[备份配置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L401-L402)包含两种颜色。

新版的[选色面板](../src/ShelfCardColor.tsx)支持预设、系统选色和六位或八位十六进制输入。[配色逻辑](../src/shelf-card-colors.ts)先将半透明色和主题底色合成，再按亮度选取标题与次要文字颜色。[书架](../src/Bookshelf.tsx)和[文件夹](../src/ShelfFolders.tsx)按各自的布局决定是否着色。[新版 ZIP](../src/storage.ts)随书架布局恢复两种选择，缺省时跟随主题。详见[验证记录](VALIDATION.md#书架与文件夹的日间和夜间卡片背景颜色)。Windows 和 Linux WebKit 18、Chromium 143 已验日夜切换、列表与网格边界、重置和新版 ZIP 恢复。[CI #351](https://github.com/suixincrazy/legado-tauri/actions/runs/53070671295) 的 iPhone 和 iPad 模拟器各通过 97 项，含取消选色、日夜切换、横竖屏独立布局和排除图片后恢复新版 ZIP。Android 和 iOS 构建通过，真机交互待验。

构建 27010103。经典版用[顶部标签书架](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/style1/books/BooksFragment.kt#L172-L186)和[文件夹书架](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/style2/BookshelfFragment2.kt#L142-L156)的条目间距分开列表行。固定 MD3 按[横竖屏](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L130-L147)分别选择[列表或网格](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L249-L257)，在[列表选项](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L385-L398)中提供[“显示分隔线”](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/res/values-zh-rCN/strings.xml#L546)，[默认开启](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L41-L44)。[书籍](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L279-L287)在底部简介之后画线，两侧各留 16 dp，厚度为 0.5 dp。[组合封面文件夹](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L541-L591)复用列表书卡，[横排预览](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L693-L706)只在整行下方画线。

新版在[书架布局](../src/Bookshelf.tsx)中保留独立文件夹的选择。即使书架为网格，只要[文件夹](../src/ShelfFolders.tsx)使用列表或横排预览，仍可开关分隔线。[列表样式](../src/legado.css)沿每张卡片的底边画线，低像素密度时保留一个像素，两倍及以上密度时缩到半个 CSS 像素。参照[上游布局备份项](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L375-L382)，新版在[恢复布局](../src/storage.ts)时检查开关类型。详见[验证记录](VALIDATION.md#书架与文件夹的列表分隔线)。Windows 和 Linux WebKit 18、Chromium 143 已验列表分隔线、独立布局和新版 ZIP 恢复。[CI #350](https://github.com/suixincrazy/legado-tauri/actions/runs/53050234929) 的 iPhone 和 iPad 模拟器各通过 96 项，含底部简介、横排预览、横竖屏切换和布局恢复。Android 和 iOS 构建通过，真机交互待验。

构建 27010102。经典版的[普通列表](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list.xml#L14-L27)、[紧凑列表](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list2.xml#L14-L27)和[文件夹](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list_group.xml#L12-L23)都把封面约束在卡片上下边之间。固定 MD3 的[列表设置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L385-L387)在开启[显示更多信息](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L479-L501)后提供“封面垂直居中”，[默认开启](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L39-L42)。[列表书卡](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L218-L237)只切换封面的对齐方式。[列内简介和下方简介](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L976-L998)分别放在文字列和主行下方，后者不影响封面位置。[文件夹列表](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L541-L586)共用书卡的对齐规则，横排预览单独处理。

新版的简介、标签和最新章节已有独立开关。[书架布局](../src/Bookshelf.tsx)沿用“显示书籍简介”作为显示对齐选项的条件。若书架为网格而[组合封面文件夹](../src/ShelfFolders.tsx)为列表，仍能调整文件夹。[对齐样式](../src/legado.css)只作用于列表的封面，不移动文字。参照[上游的布局备份项](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L376-L382)，新版将这一选择和简介位置[分别保存](../src/storage.ts)。详见[验证记录](VALIDATION.md#书架与文件夹的列表封面垂直居中)。Windows 和 Linux WebKit 18、Chromium 143 已验列表对齐、独立布局和新版 ZIP 恢复。[CI #349](https://github.com/suixincrazy/legado-tauri/actions/runs/53028187826) 的 iPhone 和 iPad 模拟器各通过 95 项，含简介位置、横竖屏切换和布局恢复。Android 和 iOS 构建通过，真机交互待验。

构建 27010101。经典版从[书架布局菜单](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/menu/main_bookshelf.xml#L55-L59)进入设置，[列表书封](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list.xml#L14-L27)、[网格书封](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid.xml#L31-L40)、[列表文件夹](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list_group.xml#L12-L23)和[网格文件夹](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid_group.xml#L27-L35)都有各自的封面边界。固定 MD3 在[标题行数下方](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L593-L610)提供“封面阴影”，[默认关闭](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L44-L47)。[列表](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L218-L231)和[网格](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L120-L128)共用[封面容器](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L292-L307)，阴影随外形变化。[文件夹](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L966-L996)也传入开关，组合封面有[统一底色](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L379-L391)，而[横排预览](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L661-L693)独立绘制。

新版在[书架](../src/Bookshelf.tsx)和[文件夹](../src/ShelfFolders.tsx)上控制投影，普通封面沿外框投影，沉浸网格把[阴影](../src/legado.css)限制在 1 像素间隙内。对应上游[布局备份项](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L394-L400)，设置随[新版 ZIP](../src/storage.ts)恢复。Windows 和 Linux WebKit 18、Chromium 143 已验封面、布局边界和恢复。iPhone 和 iPad 模拟器已验普通列表书架、紧凑列表文件夹、横屏网格及不含封面图片的新版 ZIP 恢复。Android 和 iOS 构建通过，真机交互待验。详见[验证记录](VALIDATION.md#书架与文件夹的封面阴影)。

构建 26123107。经典版在封面下方用 12sp 显示[书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid.xml#L83-L95)和[文件夹名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid_group.xml#L60-L71)，覆盖在封面上的[书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid2.xml#L44-L60)和[文件夹名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid_group2.xml#L42-L58)用 11sp。固定 MD3 增加[小号标题开关](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L365-L372)，[默认关闭](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L43-L46)。[覆盖书名](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L129-L138)和[封面下方的书名](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L154-L161)都能从 `labelMedium` 切换至 `labelSmall`，与对齐和行数分开控制。[文件夹](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L988-L995)和[书籍](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L2024-L2030)共用这个选择。

新版保留[书架](../src/Bookshelf.tsx)和[组合封面文件夹](../src/ShelfFolders.tsx)各自的常规字号。参照 MD3 的[小号标签](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/theme/Typography.kt#L36-L38)，开启后只把[网格标题](../src/legado.css)调为 11 CSS 像素。与上游的[布局备份项](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L394-L399)一样，字号、对齐和行数分别保存，由[新版 ZIP](../src/storage.ts)恢复。详见[验证记录](VALIDATION.md#书架与文件夹的网格小号标题)。Windows 和 Linux WebKit 18、Chromium 143 已验网格字号、独立布局和新版 ZIP 恢复。iPhone 与 iPad 模拟器已验列表书架与独立网格文件夹、横屏覆盖标题和分屏宽度下的恢复。Android 和 iOS 构建通过，真机交互待验。

构建 26123106。经典版的[网格书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid.xml#L87-L91)和[文件夹名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid_group.xml#L64-L68)在封面下方居中，覆盖在封面上的[书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid2.xml#L48-L52)和[文件夹名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid_group2.xml#L46-L50)靠左。新版采用固定 MD3 的[标题居中开关](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L374-L381)，[默认开启](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L44-L46)。[封面下方](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L155-L162)和[覆盖书名](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L133-L138)都能在居中与行首对齐之间切换。

[组合封面文件夹](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L514-L521)和[书籍](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L2026-L2029)共用对齐方式。新版的[布局面板](../src/Bookshelf.tsx)也支持只给[文件夹](../src/ShelfFolders.tsx)使用网格，按[文字方向](../src/legado.css)决定行首位置。对齐与标题行数[分别保存](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L395-L399)，由[新版 ZIP](../src/storage.ts)恢复。详见[验证记录](VALIDATION.md#书架与文件夹的网格标题居中)。Windows 和 Linux WebKit 18、Chromium 143 已验文字方向、网格标题对齐和恢复。iPhone 与 iPad 模拟器已验列表书架与独立网格文件夹、横屏覆盖标题和分屏宽度下的新版 ZIP 恢复。Android 和 iOS 构建通过，真机交互待验。

构建 26123105。经典版的[普通列表书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list.xml#L59-L69)和[列表分组名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list_group.xml#L54-L65)只占一行，[封面下方的书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid.xml#L84-L95)和[覆盖书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid2.xml#L45-L60)使用两行。新版在“书架布局”中增加固定 MD3 的[标题最大行数](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L593-L601)，范围 1 至 5 行，[默认 2 行](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L43-L47)。选择 1 行可让列表恢复单行书名。

[标准网格](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L154-L164)和[列表](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L238-L248)使用同一上限，[网格文件夹](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L514-L522)与[列表文件夹](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L577-L586)同样适用。[覆盖书名](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L130-L142)仍最多两行，[横排分组标题](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L637-L644)固定一行。新版[书架](../src/Bookshelf.tsx)与[文件夹](../src/ShelfFolders.tsx)只限制可见标题的行数，保留原名和按钮的完整无障碍名称。详见[验证记录](VALIDATION.md#书架与文件夹的标题最大行数)。Windows 和 Linux WebKit 18、Chromium 143 已验一至五行、未读角标、文件夹本数和横排预览。iPhone 与 iPad 模拟器已验横竖屏切换、独立列数及新版 ZIP 恢复。Android 和 iOS 构建通过，真机交互待验。

构建 26123104 保留经典版[网格下方书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid.xml#L84-L94)、[封面上的书名](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid2.xml#L45-L62)与[分组标题](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_grid_group2.xml#L39-L56)的区别。固定 MD3 在[设置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L275-L296)中只给紧凑和仅封面两种网格显示开关，[默认关闭](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L58-L71)。新版对应“书名 → 覆盖”和“书名 → 隐藏”，不改变“紧凑列表”。

[书籍网格](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L1885-L1899)与[文件夹网格](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L918-L946)在沉浸模式下按 1 dp 间隔贴边排列。[书卡](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L82-L106)不再限制封面宽度，[封面本身](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L295-L305)和[组合封面](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L501-L512)也改为直角。新版的[书架](../src/Bookshelf.tsx)和[文件夹](../src/ShelfFolders.tsx)按[当前布局](../src/bookshelf-model.ts)分别生效。[界面](../src/legado.css)采用 1 个 CSS 像素的间距，保留 3:4 封面、屏幕安全区和手动排序的独立手柄。详见[验证记录](VALIDATION.md#书架与文件夹的沉浸网格)。Windows 和 Linux WebKit 18、Chromium 143 已验贴边间距、直角封面、自动排列和独立排序手柄。iPhone 与 iPad 模拟器已验书名切换、书架与文件夹的独立列数及新版 ZIP 恢复。Android 和 iOS 构建通过，真机交互待验。

构建 26123103 参考经典版在[书架管理页](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageActivity.kt#L202-L209)按手动排序条件启用拖动的做法。经典版[拖动结束](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookAdapter.kt#L179-L201)后保存顺序，必要时[将筛选结果合并到全局顺序](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageViewModel.kt#L80-L94)。MD3 在[书架网格](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L1944-L1954)里处理移位，用[长按拖动](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L2141-L2153)和[结束后保存](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfViewModel.kt#L1222-L1248)区分拖动中与已保存的顺序。

新版继续用[书卡手柄](../src/Bookshelf.tsx)排序，长按书卡仍打开详情。[边缘滚动](../src/useShelfReorder.ts)使用实际可见的书架区域，手指停在边缘时逐帧滚动并更新落点。滚动速度、触发距离和落点高亮是新版的交互设计。松手后才由[书架](../src/App.tsx)核对当前可见书籍和置顶分区，通过[现有事务](../src/storage.ts)保存。详见[验证记录](VALIDATION.md#书架拖动排序时自动滚动)。Windows 和 Linux WebKit 18、Chromium 143 已验拖至首尾、改变窗口尺寸时取消和组内顺序恢复。iPhone 与 iPad 模拟器已验组内列表、横屏网格和新版 ZIP 恢复。Android 与 iOS 构建通过，真机交互待验。

构建 26123102 采用经典版[普通书籍](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list.xml#L15-L17)、[紧凑书籍](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list2.xml#L15-L17)和[分组](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/item_bookshelf_list_group.xml#L13-L15)的列表样式。经典版宽度为 66、48 和 66 dp。新版默认保留已有普通书籍 66、紧凑书籍 48、普通文件夹 60、紧凑文件夹 48 的宽度，封面比例为 3:4。

按固定 MD3 的[书架](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L204-L211)和[文件夹](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L453-L460)配置，关闭“跟随布局”后使用[初始值 84](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L52-L53)，可调 40 至 120。[书籍](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L1022)与[分组](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L586)共用宽度，[网格另存](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L405-L408)。新版[书架](../src/Bookshelf.tsx)和[文件夹](../src/ShelfFolders.tsx)在空间不足时自动减列，设置随新版 ZIP 恢复。详见[验证记录](VALIDATION.md#书架与文件夹的列表封面宽度)。Windows 和 Linux WebKit 18、Chromium 143 已验窄屏减列及宽度重置。iPhone 和 iPad 模拟器均通过普通与紧凑列表切换、独立网格宽度、新版 ZIP 恢复与忽略布局用例。Android 和 iOS 构建通过，真机交互待验。

[2026-12-31 全域复核](audit/REVIEW-20261231.md)重新核对了 23 个功能域和近 19 轮的产品证据。上次列出的管理页手动刷新已在 26122801 交付。书架、组内书籍和组合封面文件夹已有横竖屏布局、多列列表和网格尺寸设置，复核时列表封面宽度仍由样式固定。

固定 MD3 的[书架列表宽度](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L204-L211)与[文件夹列表宽度](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L453-L460)用同一设置。复核时计划保留新版普通、紧凑布局各自的默认尺寸，另提供共享的自定义宽度。固定官方版、MD3 与新版的尺寸差异见[列表封面宽度](audit/REVIEW-20261231.md#下一项列表封面宽度)。

构建 26123101 保留经典版的[书架布局入口](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/BaseBookshelfFragment.kt#L279)。对照固定 MD3 的[网格尺寸设置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L298-L363)、[默认值](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L53-L57)、[封面居中与缩放](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L99-L123)、[书架网格](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L1892-L1898)、[文件夹网格](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L914-L927)及[备份项目](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L406-L408)。

新版[书架](../src/Bookshelf.tsx)和[组合封面文件夹](../src/ShelfFolders.tsx)共用一套网格尺寸设置，以一个模式表示两个开关的三种有效组合。手选列数沿用两至六列，自动排列按可用空间计算，可超过六列。网格封面宽度随新版 ZIP 中的书架布局保存。Windows 与 Linux WebKit 18、Chromium 的网格检查通过。iPhone 和 iPad 模拟器均验证了自动排列、固定列数与宽度的切换、新版 ZIP 恢复和忽略布局。Android 和 iOS 构建通过，真机交互待验。列表封面宽度、沉浸网格和其他样式未纳入。详见[验证记录](VALIDATION.md#书架与文件夹的网格封面宽度)。

构建 26123008 沿用固定上游的[书架布局入口](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/BaseBookshelfFragment.kt#L279)，对照固定 MD3 的[书架列表列数](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L451-L477)、[文件夹列表列数](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L183-L204)、[书籍排列](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L1878-L1897)、[文件夹排列](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L914-L929)与[备份项目](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L388-L395)。

新版[书架设置](../src/Bookshelf.tsx)在普通和紧凑列表中提供一至五列选项。[书架和文件夹](../src/bookshelf-model.ts)分开保存列表与网格列数，支持独立的横竖屏配置。为给书名、封面和拖动手柄留出空间，窗口过窄时实际列数可低于所选值。新版 ZIP 按应用自身模型恢复。WebKit 18、Chromium 及新版 ZIP 回归通过。Android 和 iOS 构建通过。iPhone 和 iPad 模拟器分别验证了横竖屏列数、列表与网格切换、文件夹独立设置、重启与恢复。真机交互待验。固定封面宽度及其他 MD3 布局设置未纳入。详见[验证记录](VALIDATION.md#书架与文件夹多列列表)。

构建 26123007 对照固定 MD3 的[分方向文件夹配置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L134-L208)、[文件夹布局读取](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L539-L553)及[备份项目](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L390-L395)。新版[书架设置](../src/Bookshelf.tsx)可为组合封面文件夹保存横竖屏布局，默认随书架。组内书籍、横排封面及阅读数据保持原有行为。Android 和 iOS 构建通过。iPhone 与 iPad 模拟器分别验证了组合封面跟随书架、按方向独立选择布局、重启、新版 ZIP 恢复和忽略布局。真机交互待验；多列列表、固定封面宽度及其余 MD3 布局配置仍待适配。详见[验证记录](VALIDATION.md#横竖屏独立文件夹布局)。

构建 26123006 对照固定上游的[书架布局入口](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/BaseBookshelfFragment.kt#L279)和固定 MD3 的[分方向布局设置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L247)、[书架布局选择](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L1867)及[备份项目](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/storage/BackupConfig.kt#L376)。新版[书架设置](../src/Bookshelf.tsx)以当前窗口方向切换设置，保留已有列表和两至六列网格。组合封面文件夹随书架布局；横排封面数量、排序及分组继续独立管理。使用新版备份格式。两种浏览器的布局回归和 Android、iOS 构建通过。iPhone 和 iPad 模拟器分别验证分方向设置、重启及新版 ZIP 恢复。真机交互待验；多列列表、固定封面宽度及文件夹分方向独立设置未纳入。详见[验证记录](VALIDATION.md#横竖屏独立书架布局)。

构建 26123005 对照固定 MD3 的[悬浮开关](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/themeConfig/TopBottomBarSettingsSection.kt#L111)、[浮动胶囊与选中拖动](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/widget/components/FloatingBottomBar.kt#L145)及[底栏避让容器](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/FloatingNavigationContainer.kt#L20)。新版在[主导航](../src/MainNavigation.tsx)保留可见入口和顺序，拖动选中项时预览位置，松手再切页；页面滚动和快滚控件保留胶囊下方所需的安全区。设置独立存入新版主题备份。双浏览器布局及应用夹具已验。Android 和 iOS 构建通过。iPhone 和 iPad 模拟器验证了底栏显隐、入口切换、重启和新版主题备份恢复。设备交互待验。液态玻璃、朗读胶囊、段评网页和其他导航布局未纳入。详见[验证记录](VALIDATION.md#悬浮底栏)。

构建 26123004 对照固定 MD3 的[导航动画设置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/themeConfig/ThemeConfigScreen.kt#L343)、[默认进出](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainActivity.kt#L897)和[Miuix、缩放](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainNavigationTransition.kt#L66)。新版[全屏路由](../src/use-main-panel.ts)按设置区分打开和返回，主题备份独立保存选择。浏览器七组布局、从右向左排版、键盘、重启、备份与直接切换分支通过。原生预测式返回、并排双栏、额外首页和其他导航样式未纳入此项。选择框沿用书架管理的下拉样式，保留原生选项交互。Android 和 iOS 构建通过。iPhone 和 iPad 模拟器分别验证了三种样式的进出、选择框触控范围、新版备份恢复及墨水屏直接切换。设备交互待验。详见[验证记录](VALIDATION.md#导航动画)。

构建 26123003 对照固定 MD3 的[显示导航栏开关](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/themeConfig/TopBottomBarSettingsSection.kt#L103)、[导航栏显隐](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainScreen.kt#L331)与[横向分页](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainScreen.kt#L686)。新版[主题设置](../src/ThemeSettings.tsx)默认显示底栏，[主界面](../src/App.tsx)关闭时保留分页和系统安全区，左上角[菜单](../src/MainNavigation.tsx)也能选中可见的页面。显隐随新版主题配置备份，底栏顺序和标签配置不变。浏览器七组布局、重载和新版备份已验。Android 和 iOS 构建通过；iPhone 和 iPad 模拟器验证了底栏显隐、继续切页和新版备份恢复。设备交互待验。本项不包含侧栏、悬浮底栏或其它导航布局。详见[验证记录](VALIDATION.md#显示导航栏)。

构建 26123002 参照官方[主界面 ViewPager](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/activity_main.xml#L9)和[底栏选中同步](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/MainActivity.kt#L632)，以及 MD3 的[主页面横向分页](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainScreen.kt#L686)。官方[书架标签页](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/style1/BookshelfFragment1.kt#L71)先滑组；[文件夹模式](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/style2/BookshelfFragment2.kt#L266)仅在存在相邻分组时由书架接手，[RecyclerView 手势](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/widget/recycler/RecyclerViewAtPager2.kt#L31)在边界把滑动交还主页面。

新版[手势](../src/main-page-swipe.ts)只处理主内容区的单指横滑，松手后按[当前可见分组和底栏顺序](../src/App.tsx)切换，并使用轻量滑入动画。保留系统边缘、纵向滚动、内层横向区域和拖动排序。入口、书架分组、显隐及备份沿用新版数据，额外首页、隐藏整条底栏和 MD3 的完整动画选项另行验收。Android 和 iOS 构建通过。iPhone 和 iPad 模拟器均已验证可见入口切换、分组边界、文件夹返回焦点和新版备份恢复，设备手势仍待验。详见[验证记录](VALIDATION.md#主界面滑动切页)。

构建 26123001 从官方[主题设置](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/config/ThemeConfigFragment.kt#L258)进入[底栏图集](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/config/BottomBarSkinActivity.kt#L130)。参考[图片分配](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/config/BottomBarSkinAssignActivity.kt#L144)、[文件名规则](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/BottomBarSkinFormat.kt#L34)、[压缩包限制](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/BottomBarSkinArchive.kt#L13)和[套装保存](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/BottomBarSkinManager.kt#L178)，保留四个入口的状态预填、同名编号、切换、编辑、导出、分享和删除确认。

新版[管理页](../src/NavigationIconPacksSetting.tsx)同时提供长按与可聚焦的菜单按钮。新版[图集模型](../src/navigation-icon-packs.ts)为各套图分配独立标识，重命名后仍能保持选择。未分配的入口使用内置图标，个人图标单独保留。沿用单图的 PNG、JPEG、WebP 解码范围和单图上限，允许只配未选中图片。导出 ZIP 仅写入已分配的 PNG。位图尺寸上限、图片格式范围和存储方式与官方不同，不复用旧目录或备份格式。iPhone 和 iPad 模拟器均验证了从 ZIP 预填、切换三类图标、编辑、删除和恢复。两端也验证了原生导出选择器和分享面板的显示、完成与取消回调、临时文件清理，iPad 另核对了弹出位置。系统文件实际写入与接收方交互待验。详见[验证记录](VALIDATION.md#底栏图集)。

构建 26122810 迁移经典四入口的图标配置。官方[底栏图标](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/MainActivity.kt#L595)分配到固定的菜单入口，只设置选中图标时，[未选中状态](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/BottomBarSkinManager.kt#L90)会淡化。MD3 [图标管理](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/themeConfig/NavIconManageSheet.kt#L52)提供两列图片和单项更换、删除；[底栏绘制](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainScreen.kt#L1146)保留图片比例。

新版[图标设置](../src/NavigationIconSettings.tsx)沿用这两种状态，把本地图片缩成小图随应用设置保存。图标与入口绑定，隐藏后仍可管理。浏览器已验证三种图片格式、状态回退、排序、焦点、新版备份及七组布局。iPhone 和 iPad 模拟器均验证了按比例缩图、切页、隐藏后管理、单项删除与恢复后重载。此版仅覆盖四个经典入口的图标分配；整套图集的导入、导出和分享见构建 26123001。额外首页仍未实现。详见[验证记录](VALIDATION.md#导航栏图标)。

构建 26122809 延续官方[主界面布局](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/activity_main.xml#L23)的纯图标底栏。MD3 在[导航设置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/themeConfig/MainNavigationSettingsSection.kt#L113)列出[四种显示方式](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/res/values-zh-rCN/arrays.xml#L208)。按[底栏判断](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainScreen.kt#L627)和[显示模式映射](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/widget/components/navigation/AppNavigationBar.kt#L58)，“自动”和“选中时显示”都只展示当前入口的文字，“常驻”展示所有可见入口的文字，“不显示”仅保留图标。

新版在[主界面设置](../src/MainNavigation.tsx)中分别保存四个选项，默认选择“不显示”。文字随当前页和入口顺序变化，图标沿用选中与未选中两套样式。按钮始终以入口名称提供无障碍标签，可见文字节点不另设无障碍名称。浏览器验证了七组布局、主题和安全区；iPhone 和 iPad 模拟器均验证了四种选择、隐藏入口、重新加载后切页和返回书架。详见[验证记录](VALIDATION.md#导航栏标签显示方式)。

构建 26122808 保留官方[底栏菜单](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/menu/main_bnv.xml#L5)的四个图标和默认顺序。官方[入口显示逻辑](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/MainActivity.kt#L487)允许隐藏发现和订阅。MD3 [根据路由排序](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainDestination.kt#L39)，再按[可见性筛选](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainViewModel.kt#L99)，在[首页与导航](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/themeConfig/MainNavigationSettingsSection.kt#L42)提供拖动及无障碍移动。

新版在[主界面设置](../src/MainNavigation.tsx)调整四个经典入口，书架和我的始终可用。拖动时标明落点，在目标行松手后保存；也可以点按箭头或用键盘调整。启动页面列表与底栏使用相同顺序，隐藏项保留原位置和选择，启动时找不到可见的指定页面就回到书架。恢复默认顺序只重排入口。Chromium、Windows 和 Linux WebKit 18 均已验证拖动、键盘排序与重载。iPhone 和 iPad 模拟器均已验证移动隐藏入口、重新显示和启动页回退。本项不包含 MD3 的额外首页、图标替换和导航标签模式。见[验证记录](VALIDATION.md#底栏顺序)。

构建 26122807 对照官方[自动跳转开关](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/xml/pref_config_other.xml#L41)、[欢迎页启动顺序](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/welcome/WelcomeActivity.kt#L129)和[最近阅读查询](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/dao/BookDao.kt#L173)。启动时先建立主页，再按最后阅读时间选书。书架顶部的续读入口另有一条优先已有阅读位置的查询。MD3 的[设置项](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/otherConfig/OtherConfigScreen.kt#L116)和[启动路由](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainActivity.kt#L594)也把阅读页放在主页之上，并在[首次处理后](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/MainActivity.kt#L803)清除自动跳转标记。

新版从[书库中的阅读时间](../src/MainNavigation.tsx)选择已打开过的具体副本，时间相同时先选较晚加入的书，再按书籍 ID 稳定选定。书架置顶、筛选、计时记录与第一章是否翻过页均不影响选择。无阅读时间、缺少当前章节或需要重新选择本地文件时保留启动页。已有缓存可以离线续读，未缓存的在线章节需要可用的书源。用户先操作时，[启动流程](../src/App.tsx)取消尚未结束的云端检查。Chromium、Windows 和 Linux WebKit 18，以及 iPhone 和 iPad 模拟器均已验证同名副本选择、返回启动页、切换主题不重开和缺少目录时的回退。见[验证记录](VALIDATION.md#自动跳转最近阅读)。

构建 26122806 对照官方[主界面开关](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/xml/pref_config_other.xml#L56)、[默认值](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/config/AppConfig.kt#L397)、[发现页布局](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/fragment_explore.xml#L25)及[滚动条绑定](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/explore/ExploreFragment.kt#L153)。开关位于“显示发现”和“显示订阅”之间，默认关闭。开启时用快速滚动条替代发现列表的系统滚动条。MD3 的[发现列表](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/explore/ExploreScreen.kt#L193)也将书源标题和分类放在同一滚动区。

新版在[主界面设置](../src/MainNavigation.tsx)中单独保存发现页开关，和书架共用[滑块与轨道](../src/FastScroller.tsx)。展开分类后按内容总高度更新位置，筛选结果能在一屏内显示时归顶并隐藏滑块。右侧为触控留出 44 像素，避免拖动时误触分类。iPhone 和 iPad 模拟器均通过独立开关、按组筛选、分类展开与收起用例。Android 设备交互和 iOS 真机交互待验。见[验证记录](VALIDATION.md#发现页快速滚动条)。

构建 26122805 对照官方[书架布局开关](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/dialog_bookshelf_config.xml#L91)和[默认值](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/config/AppConfig.kt#L698)。[标签页](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/style1/books/BooksFragment.kt#L190)和[文件夹](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/style2/BookshelfFragment2.kt#L159)共用这个开关，开启时替代原有滚动条。MD3 的[文件夹预览](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L947)和[组内书架](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfScreen.kt#L1991)也共用此设置。发现页另有独立开关。

新版[书架快速滚动条](../src/FastScroller.tsx)沿用[轨道与滑块尺寸](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/values/dimens.xml#L27)及[点击、拖动和淡出行为](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/widget/recycler/scroller/FastScroller.kt#L293)。触控区扩至 44 像素宽。原版按条目序号定位，新版按可滚动高度换算位置，使组合封面、横排预览和不同高度的书卡共用同一轨道。筛选后只要所有结果都能在一屏内显示，书架就回到顶部。恢复长列表时重新计算滑块位置。新版 ZIP 只保存开关，不记录滑块位置。iPhone 与 iPad 模拟器均通过筛选、归顶和恢复用例。Android 设备交互和 iOS 真机交互待验。见[验证记录](VALIDATION.md#书架快速滚动条)。

构建 26122804 对照官方[书架布局开关](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/dialog_bookshelf_config.xml#L99)、[顶部布局](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/layout/view_bookshelf_header.xml)、[点击、长按和刷新逻辑](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/BaseBookshelfFragment.kt#L120)。续读行固定在标签页或文件夹的列表上方，显示书名、当前章节和[按目录计算的百分比](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/book/BookExtensions.kt#L403)。“最近阅读”和“书架统计”各自默认关闭。

[选书与统计](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/dao/BookDao.kt#L176)基于整个书架，优先有阅读位置的书，再按阅读时间倒序排列。新版从[在架副本](../src/bookshelf-model.ts)计算，不查计时记录。阅读时间相同时优先最近加入的副本，仍并列时按书籍 ID 稳定选择。[顶部入口](../src/Bookshelf.tsx)与书卡共用点击和长按手势，按同一 ID 打开正文或详情。两个开关随新版布局备份，不保存额外的续读指针。iPhone 和 iPad 模拟器均通过同名副本选择、点击、长按和移出回退用例。三种 Android 签名包、未签名 IPA 及 Xcode 工程已核验。Android 设备交互和 iOS 真机交互待验。见[验证记录](VALIDATION.md#书架顶部最近阅读)。

构建 26122803 对照 MD3 的[书架配色开关](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L571)、[管理面板](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/themeConfig/LabelColorManageSheet.kt#L39)和[标签着色](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L954)。每本书按去重后实际显示的标签位置循环取色。关闭时保留配色，列表为空则使用默认颜色。

[按主题生成](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/config/TagColorGenerator.kt#L9)以当前主色色相为起点，每隔 45° 生成一组，文字的饱和度、亮度为 75%、45%，背景为 35%、90%。[手动选色](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/config/themeConfig/LabelColorManageSheet.kt#L141)保留所选文字色，背景使用同一色相和 90% 亮度，饱和度取原值的 40%，上限 35%。新版用[颜色对](../src/shelf-tag-colors.ts)和[可取消的预览](../src/ShelfTagColors.tsx)，点“确定”才保存整组改动。开关和颜色随新版书架布局备份。iPhone、iPad 模拟器均通过配色用例，三种 Android 签名包、未签名 IPA 及 Xcode 工程已核验。Android 设备交互和 iOS 真机交互待验。见[验证记录](VALIDATION.md#书架自定义标签颜色)。

构建 26122802 对照 MD3 的[书架标签设置](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L542)和[确认对话框](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookshelfConfigSheet.kt#L749)。普通列表在简介前显示[可横向滚动的标签](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookItem.kt#L931)，按用户标签、书源分类、整书字数排序。按[上游筛选与搜索规则](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/main/bookshelf/BookShelfItem.kt#L63)，只对展示的来源去重，搜索始终使用全部标签。

上游[详细内容默认关闭](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/domain/model/settings/BookshelfSettings.kt#L15)。新版沿用独立的简介和最新章节开关，“显示标签”也默认关闭，初次打开时三项全选。[用户标签](../src/BookDetails.tsx)与备注分开存储，[换源时保留用户标签](../src/book-update.ts)，对应官方 [Book.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/entities/Book.kt#L460)。[书架和分组搜索](../src/bookshelf-model.ts)使用新版书籍中已有的[标签数据](../src/shelf-tags.ts)。本次只覆盖文字标签显示和筛选，不含自定义配色和拖动排序编辑器。CI 验证、iPhone 与 iPad 模拟器和产物核验通过，Android 设备交互和 iOS 真机交互待验。见[验证记录](VALIDATION.md#书架标签显示内容)。

构建 26122801 补上[全域复核](audit/REVIEW-20261227.md)中列出的[管理页选择菜单](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/menu/bookshelf_menage_sel.xml#L49)中的“更新详情和目录”。它与首页按当前分组更新、阅读页更新单书共用标识 `menu_update_toc`，但操作范围不同。

[管理页](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageActivity.kt#L401)只提交[非本地且允许更新](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/TocUpdateRequests.kt#L20)的勾选书。[主界面](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/MainActivity.kt#L477)不套用“只更新已读”，要求刷新详情且不预下载正文。[保存时](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/MainViewModel.kt#L249)核对书源并保留当前非空书名和作者。

新版从[当前可见的勾选项](../src/LibraryManager.tsx)取目标，[逐本读取详情和目录](../src/library-catalog-update.ts)。[写入时](../src/storage.ts)在同一事务内核对书籍地址、更新权限、书源版本及本次改动的脚本状态，再按最新书籍记录[合并章节、进度和书签](../src/book-update.ts)。停止会取消当前请求，未完成的书不写入。此入口只执行一次，不创建自动更新任务。见[验证记录](VALIDATION.md#书架管理更新详情和目录)。

构建 26122702 对照官方[恢复书源封面的确认框](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageActivity.kt#L354)、[批量处理](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageViewModel.kt#L291)、[条件写入](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/dao/BookDao.kt#L321)和[换源保留自定义封面](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/entities/Book.kt#L457)。原版按本地副本、自定义封面、书源封面的顺序选图。“恢复书源封面”清除前两项，区别于只删除本地副本的“恢复网络封面”。

新版在编辑封面时用 `sourceCoverUrl` 保留原图，空字符串表示没有原图。刷新目录或换源后继续显示用户选择的图片，恢复时使用当前书源的原图。确认后逐本核对书籍地址、书源和封面字段，在同一事务内只修改封面。旧记录若只剩一个地址且无法区分原图与编辑结果，保留该地址，不猜测历史图片。

构建 26122701 对照官方[书架管理确认框](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageActivity.kt#L342)、[批量恢复逻辑](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageViewModel.kt#L272)和[有条件的数据库更新](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/dao/BookDao.kt#L307)。上游的“恢复网络封面”只清除已保存的副本，另一个操作“恢复书源封面”才会同时删除自定义封面。

新版保留这一差别。确认框列出筛选后勾选的书籍数量和其中有本地副本的数量。写入时比对确认前的封面和书源，使用事务内的最新记录清除副本及其分享引用，保留自定义地址、进度、书签和备注。清除副本不依赖网络；重新显示时能否加载图片取决于网络和原地址的可用性。

构建 26122601 对照官方 [Book.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/entities/Book.kt)、[BookCoverPersistence.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/book/BookCoverPersistence.kt)、[BookshelfManageViewModel.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageViewModel.kt) 和 [BookDao.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/dao/BookDao.kt)。上游逐本读取最新记录，用 Glide 验证图片可解码后保存到本地文件，最后按原书源和封面信息有条件地更新数据库。

新版只处理筛选后仍可见的勾选项。单张图片最多 4 MiB，先核对文件头，再由浏览器解码。成功后把 data URL 存入书籍的 `persistedCoverUrl` 字段，保留原地址。写入时在同一事务中重新比对书源、封面、自定义地址和已有本地图片，避免覆盖后续编辑。新版 ZIP 可携带本地图片；恢复时忽略封面或备份本身未包含封面，均保留当前封面及其地址。

构建 26121501 对照官方 [书架管理](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageViewModel.kt#L129)、[书源选择](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/SourcePickerDialog.kt#L87) 和 [精确搜索](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/model/webBook/WebBook.kt#L556)。新版按当前列表顺序逐本查找，跳过本地书及同源书，支持筛选已启用的书源和设置 0 至 9999 秒的间隔。上游取首条精确匹配。新版按详情地址去重，遇到多个匹配地址、作者缺失、详情不符或目录不可用时保留原书。每本书写入前核对书籍和目标源，避免覆盖期间发生的修改。

构建 26121401 对照官方 [书架管理菜单](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/res/menu/bookshelf_manage.xml#L16)、[BookshelfManageActivity.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageActivity.kt#L291) 和 [GroupManageDialog.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/group/GroupManageDialog.kt#L55)。新版从书架管理直接打开已有的分组编辑页，返回时保留原列表状态。两处入口共用保存逻辑。删除分组时，在同一事务中移除分组及对应的书籍归属。即使新组复用了被删除的编号，也需要重新选择筛选范围或批量目标。

构建 26121303 对照官方 [AppConfig.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/config/AppConfig.kt#L692)、[BookshelfManageActivity.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageActivity.kt#L292) 和 [BookAdapter.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookAdapter.kt#L89)。原版默认允许在书架管理中点击书名打开详情。新版复用现有详情页，以书籍 ID 区分同名书。书名和勾选区域分别响应点击，开关随新版 ZIP 的设置一起备份。

构建 26121302 对照官方 [BaseBookshelfFragment.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/main/bookshelf/BaseBookshelfFragment.kt#L215)、[BookshelfManageActivity.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageActivity.kt#L224)、[BookGroupDao.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/dao/BookGroupDao.kt#L24) 和 [BookDao.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/dao/BookDao.kt#L30)。原版从书架传入当前分组，按分组读取并排序书籍，再应用搜索条件。新版管理页复用书架的分组和排序规则，按分组 ID 区分筛选范围和批量修改目标。书架上隐藏的分组也能筛选。勾选随管理页关闭而清空，分组和成员关系沿用新版 ZIP 备份。

构建 26121301 对照官方 [BookAdapter.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookAdapter.kt#L136) 和 [BookshelfManageActivity.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/manage/BookshelfManageActivity.kt#L274)。按当前列表中首尾已选项的位置补齐区间，保留筛选范围外的勾选。新版用书籍 ID 区分同名书，计数、批量修改和删除只取当前结果中的已选书籍。勾选状态随管理页面关闭而清除，无需新增备份字段。

构建 26121203 对照官方 [TextActionMenu.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/read/TextActionMenu.kt#L201) 的选文“分享”操作。新版复用 Android 和 iOS 文本分享接口，正文只传选中文字，不附带书名、链接或整章内容。浏览器使用 Web Share，无法打开时提供只读预览。分享与复制均无需新增设置或备份字段。

构建 26121202 对照官方 [AppConfig.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/config/AppConfig.kt#L256)、[SearchContentViewModel.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/searchContent/SearchContentViewModel.kt)、[ContentSearch.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/read/ContentSearch.kt) 和 [ContentSearchScope.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/searchContent/ContentSearchScope.kt#L122)。新版沿用默认关闭、记忆选择、区分大小写和按实际匹配长度跳转的行为。正则在独立 Worker 中执行，使用 WebView 支持的 JavaScript Unicode 语法，Java Pattern 专用语法可能不可用。跳过无法高亮的空匹配，向上查找保留最近的命中。开关随新版阅读偏好备份。[验证详情](VALIDATION.md#正文正则搜索)

构建 26121201 对照官方 [TextActionMenu.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/read/TextActionMenu.kt#L185)、[ReadBookActivity.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/read/ReadBookActivity.kt#L1571) 和 [ReadView.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/read/page/ReadView.kt#L1120)。原版在选文菜单项上绑定长按切换，点击“朗读”时按偏好读取选文或从选区开始连续播放。新版将切换手势限定在“朗读”按钮，避免长按复制等操作改变朗读范围。连续播放使用选区起点，不回退到句首。独立的“从此处朗读”保持原行为。

构建 26120905 对照固定官方 [OkHttpUtils.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/help/http/OkHttpUtils.kt) 和固定 MD3 [OkHttpUtils.kt](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/http/OkHttpUtils.kt)。两者的 AnalyzeUrl 在同一限流许可内配置请求，状态重试循环不重新执行脚本，也不捕获 await 的网络异常。官方收到 2xx 或 3xx 即停止，负数归零；MD3 收到非成功状态继续，负数会产生空范围。新版采用官方的停止条件和负数处理；只接受安全整数，超过 3 次显式拒绝。重试共用下载预算，最终响应进入已有登录检查，只在实际播放后提交会话。浏览器和原生平台仍不跟随音频重定向。底层协议栈自行重连与规则的追加尝试分开；未实现流式、预取、并发合成或进程重启后恢复队列。[验收与平台边界](VALIDATION.md#http-朗读自动重试)。

构建 26120904 对照固定官方 [AnalyzeUrl.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/model/analyzeRule/AnalyzeUrl.kt) 与固定 MD3 [AnalyzeUrl.kt](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/model/analyzeRule/AnalyzeUrl.kt)。两者依次传递混合地址片段与脚本的 `result`，替换文字片段中的 `@result`；请求选项 `js` 在地址解析后接收绝对 URL。新版在同段沙箱、脚本库与绑定中实现该受限链路，保留显式 UTF-8 校验；脚本生成的文本作为数据处理，只有最后原始文字片段可展开内嵌表达式，因此不宣称上游全部二次展开语义等价。上游 `bodyJs` 处理文本响应，二进制音频取回链路未调用它；本版明确拒绝该选项，不将其误作请求体脚本。自动 `retry`、非 UTF-8 编码及其他未实现传输选项仍明确报错，手动同段重试独立保留。[验收与平台边界](VALIDATION.md#http-朗读混合地址与请求改写)。

构建 26120903 对照固定官方 [HttpReadAloudService.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/service/HttpReadAloudService.kt) 与固定 MD3 [HttpTtsAudioSynthesizer.kt](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/readaloud/playback/HttpTtsAudioSynthesizer.kt) 的音频响应 `loginCheckJs` 调用链。两者将实际 Response 交给脚本；MD3 允许替换响应并关闭旧正文，官方还在传输异常时构造错误响应。新版明确只接受原始 `result`，提供实际状态、响应头和最多完整 64 KiB 正文，检查通过后才播放，保持会话仅在实际播放后提交；失败取消隔离并通过显式登录恢复。响应替换与异常合成响应不宣称等价。[验收与平台边界](VALIDATION.md#http-音频响应校验)。对其他混合脚本、请求选项、远程目录、流式/预取、合成并发及持久后台仍分项推进；下列旧记录保留各版本历史边界。

构建 26120902 对照固定官方 [AnalyzeUrl.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/model/analyzeRule/AnalyzeUrl.kt) 的请求脚本、共享库和 speakText/speakSpeed，以及固定 MD3 [HttpTtsAudioSynthesizer.kt](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/help/readaloud/playback/HttpTtsAudioSynthesizer.kt) 的语音/情绪参数。新版明确播放后按段准备受限动态请求，请求头在共享沙箱展开，生成正文不二次执行；临时会话在实际开始播放后提交，取消和失效结果丢弃，选择及恢复不执行网络。上游的二进制响应 loginCheckJs、混合地址脚本链、其他请求选项和独立合成并发未在本次等价实现；远程目录、流式/预取和持久后台仍缺。双浏览器实际音频、两族 IOS 各 53 项、ARMv7 升级/五份加密系统 ZIP/恢复冷启实播及五构建实际字节核对通过。[验收与平台边界](VALIDATION.md#http-动态合成请求)。下列旧版本记录保持各自历史范围，动态请求的当前范围以上述验收为准。

构建 26120901 对照固定官方与 MD3 的 `ConcurrentRateLimiter`，按规则实现固定请求窗口，保留正整数毫秒及“次数/毫秒”语义，使用单调时钟跨章和重试计量。官方 `HttpReadAloudService` 的 `pauseDuration` 限 0–10000 毫秒，只在独立段之间插入停顿；固定 MD3 的 HttpTTS 实体没有该字段，其 `synthesisThreadCount` 属于另一套合成并发配额。新版段间等待可暂停/继续，跳段章、停止、规则或引擎变更取消旧等待，等候结束重查 Cookie。三端实际音频、两族 IOS 和自身恢复通过；尚未实现 MD3 合成预取并发、动态合成、流式和持久后台队列。[验收与平台边界](VALIDATION.md#http-朗读请求限流与段间停顿)。

构建 26120804 对照固定官方 BaseReadAloudService 与 MD3 ReadAloudBookSession、ReaderReadAloudChapter 的章节取得、正文处理、队列位置和取消边界。新版在现有三端播放器中使用按需章节占位，获取成功后经净化/分段再交接音频；正文原文与临时脚本/Cookie 会话原子保存，进度按段落保存。分卷不计正文或章定时，分钟定时跨章节保留，失败同章重试；暂停、跳章、换书/引擎及恢复隔离旧请求，手动阅读导航重新建立队列。WebView 运行期间可返回书架继续，系统挂起后未取正文无持久执行保证；普通 Reader 全部取文链路、动态合成与专用媒体仍不据此完成。[验收与平台边界](VALIDATION.md#未缓存章节与连续朗读)。

构建 26120803 继续对照固定官方及 MD3 的 HttpTTS、登录基类、登录界面与 HTTP 合成调用链。MD3 的 speakersJson/emotionsJson 是随规则导入的 JSON 字符串，支持平铺/分组及字段别名，不是远程目录 URL。新版增加目录选择和 currentToneID/currentSpeakerName/currentEmotionName/currentEmotionTag 静态请求绑定，明确登录时才运行受限脚本库、动态表单与登录动作。会话按完整规则定义隔离，原生 Cookie 按作用域及有效期使用，选择源状态/Cookie 必须加密备份；失败、取消和规则失效隔离迟到结果。当时缺少的未缓存章节由 26120804 补充，限流/停顿由 26120901 补充；二进制 loginCheckJs、动态合成脚本及持久后台队列仍缺。最终 CI 去重 2106 项前端/JVM、4 项 Rust、38 个 WebKit 场景，两族 IOS 各 50 项、双浏览器真实登录到音频、ARMv7 六份自身 ZIP/恢复冷启及五构建实际字节核对通过。[验收与平台边界](VALIDATION.md#http-朗读登录与语音情绪选择)。

构建 26120802 对照固定官方 HttpTTS.kt、HttpReadAloudService.kt、HttpTtsDownload.kt、AnalyzeUrl.kt 以及固定 MD3 HttpTtsAudioSynthesizer.kt，将 HTTP 定义接入缓存正文的实际合成与播放。先支持明确的文本/语速和静态 GET/POST 请求子集，分别接通浏览器 Audio、Android MediaPlayer 与 IOS AVAudioPlayer；显式播放、连续段落/缓存章、暂停继续、跳段/章、停止重试、系统切换、规则失效和自身设置恢复已验。没有字级时间戳时只按段定位；当时缺少的规则登录/导入语音情绪、未缓存章节及限流/停顿随后由 26120803–26120901 补充；动态合成脚本、远程语音目录及持久后台队列继续列缺项。最终 CI 去重 2089 项前端/JVM、4 项 Rust、38 个 WebKit 场景、两族 IOS 各 48 项，双浏览器实际音频、ARMv7 七份系统 ZIP/恢复冷启及五构建字节核对通过，具体平台边界见[验收](VALIDATION.md#缓存正文的-http-朗读)。

2026-12-08 的[23 域全域复核](audit/REVIEW-20261208.md)以 main `969b7f3` 和固定官方/MD3 为依据，复核第 101–119 轮子范围。实际取消、发现缓存、校验修订/阶段/并发及近期搜索操作不再列为整体缺失；完整搜索页面、源权重、同名换源进度迁移仍未等价。源码还确认 TXT replacement 已支持 java.putVolume，独立 volumeRule 未执行，不能将两者合称未实现。六份 CSV 和旧报告保持快照，本轮不构建或重跑验收。

第 120 轮确认当时 HTTP 朗读仅保存定义，Android/IOS 仍为系统 TTS，并提出缓存正文的完整合成播放流程；后续实现与验收见上文 26120802。该次历史复核不含新播放器，动态登录/语音/情绪 UI、订阅后台、专用媒体、私密及平台补验仍分别规划。旧剩余轮次估计不机械扣减，具体退出条件见报告；第 120 轮只更新 26120801 草稿正文及三个文档附件，二进制目标保持 `c301e0e`。

构建 26120801 对照固定 MD3 `SearchBookPreviewSheet.kt` 的 `heightIn(max = 160.dp)` 简介独立滚动，将新版预览的完整信息与下方操作分离；固定官方 `SearchAdapter.kt` 仍仅提供点击详情。修复长简介和加载反馈使取消操作离开视口的问题，保留准确候选和保存事务。双引擎各 7 组布局/安全区、直接坐标取消、键盘与尺寸变化，以及 Android ARMv7 升级、六份稳定自身系统 ZIP 和恢复冷启动已通过。最终主分支 IOS 18.5 原生测试两族各 44 项通过，IOS 构建与五份 CI 构建核对完成；五份构建实际 CI/草稿下载字节与 SHA256SUMS 一致，三份中文文档附件已下载核对，见[验证详情](VALIDATION.md#搜索预览操作与内容滚动)。

构建 26120707 对照固定 MD3 `SearchScreen.kt`、`SearchBookPreviewSheet.kt` 和 `BookshelfConflictController.kt` 的真实长按预览、详情与加入入口；固定官方 `SearchAdapter.kt` 仅有点击详情。新版在三种搜索结果入口提供纯文本完整简介与准确候选，明确加入才加载，取消中止请求，事务保护书源修订、重复书籍与临时脚本状态。同名不同候选保存为独立副本，未实现上游换源冲突的进度迁移选项。2062 项本地测试、37 个 WebKit 运行时、双引擎真实 HTTP/布局、两族 iOS 各 43 项、ARMv7 升级与七份稳定系统 ZIP/恢复冷启动通过；五构建与草稿字节一致。首次既有调试器超时同提交重跑通过，根因未定；平台与复验边界见[验证详情](VALIDATION.md#搜索结果长按预览)。

构建 26120508 对照固定官方 CheckSource.kt、CheckSourceConfig.kt 与 MD3 CheckSourceBottomSheet.kt、CheckSourceSettingsGateway.kt、CheckSourceSettingsRepository.kt、BookSourceCheckUseCases.kt、BookSourceCheckRepository.kt，补独立阶段、发现校验、持久设置及每源总超时。超时范围采用 MD3 的 1–300 秒，阶段依赖参考官方；域名采用可跨平台的无 Cookie HTTP HEAD，明确区别于上游端口探测。结果保持新版校验元数据及修订保护，不改原版失效分组/注释或扩展旧格式兼容。CI 去重 1887 项前端/JVM、4 项 Rust、WebKit 24 场景、iPhone/iPad 各 30 项原生检查通过；ARMv7 独立阶段、80 次请求/1 次总超时/4 次主动取消、九份有效系统 ZIP 及恢复重启通过。五构建 CI/草稿字节一致，完整原生交互等边界见[验证详情](VALIDATION.md#书源校验选项与发现检查)。

构建 26120507 对照固定官方 [BookSourceDebugModel.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/ui/book/source/debug/BookSourceDebugModel.kt)、[Debug.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/model/Debug.kt) 与 MD3 [BookSourceDebugViewModel.kt](https://github.com/HapeLee/legado-with-MD3/blob/222978c5d00aec0f285610e6f3ed0d0936596743/app/src/main/java/io/legado/app/ui/book/source/debug/BookSourceDebugViewModel.kt)。上游按会话身份隔离响应、取消任务，在停止后保留日志与已获取源码。新版统一发现与调试的取消/等待，完整配置变化使旧任务失效；五入口真实文本传输及源码精确显示在双引擎验收，保持原有运行时保护和自身数据模型。CI 去重 1861 项前端/JVM、3 项 Rust、WebKit 23 场景、iPhone/iPad 各 29 项原生检查、ARMv7 六次主动取消和六份系统 ZIP/恢复重启通过，五构建 CI/草稿字节一致。首次 iOS 既有后台渲染检查超时，同提交重跑通过，根因未确定；独立登录窗口、任意 JVM 内部取网、相机扫码和完整原生交互未据此验收。见[验证详情](VALIDATION.md#书源调试器取消与源码响应)。

构建 26120506 对照固定官方 [CheckSource.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/model/CheckSource.kt)、[CheckSourceService.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/service/CheckSourceService.kt) 和 [BookSourceDao.kt](https://github.com/LegadoTeam/legado/blob/330e606c4d57e08adc056ff8ab7a4132c784da9a/app/src/main/java/io/legado/app/data/dao/BookSourceDao.kt)。上游取消校验 job，并在提交前检查活动状态、按 revision 更新目标。新版将取消贯通四阶段文本传输，事务只保存当前源的校验元数据，拒绝并发修改、删除和同内容重建；取消及未开始项保留原结果。新增本机修订标识不进入备份，不追加旧存储格式等价目标。1852 项前端/JVM、3 项 Rust、22 个 WebKit 场景、双引擎各 11 次真实取消、iPhone/iPad 各 28 项、ARMv7 四阶段取消和七份系统 ZIP/恢复重启通过；五构建 CI/草稿字节一致。完整调试器、独立登录窗口、任意 JVM 内部取网和完整原生交互边界保持，见[验证详情](VALIDATION.md#书源校验取消与结果保存)。

构建 26120505 对照固定官方/MD3 BookSourceExtensions 和 MD3 ExploreViewModel 的分类缓存及显式刷新。上游以源地址和发现配置组成缓存键；新版用完整源配置指纹，成功分类独立持久保存，取消/错误不缓存，刷新和数据恢复阻止旧结果回写。上游此流程未定义 TTL，新版不新增定时过期。控件状态实时读取；不为缓存增加旧格式兼容要求。1829 项前端/JVM、3 项 Rust、21 个 WebKit 运行时场景、双引擎各两次真实连接取消及布局/安全区、iPhone/iPad 各 27 项原生检查和 ARMv7 六份系统 ZIP/恢复重启通过。首次 iPhone 的既有取消场景超时，同提交重跑通过，根因未确定。系统 ZIP 默认排除书源状态，完整状态恢复由 WKWebView 场景单独覆盖；缓存无跨窗口实时失效。[验收详情](VALIDATION.md#发现分类缓存与刷新)。

构建 26120504 对照固定官方与 MD3 `SearchViewModel.stop` 的任务失效/取消流程，接通新版搜索与发现到已有文本传输的取消信号；保留已完成结果、每源分页和显式保存状态。发现分类/控件动作、替换查询与卸载使用独立任务生命周期，停止旧请求后再启动新运行时。1816 项去重前端/JVM、3 项 Rust、双引擎各 12 次服务器连接终止、20 个 WebKit 运行时场景、iPhone/iPad 各 26 项原生检查及 ARMv7 六次连接终止/六份自身系统 ZIP 恢复通过。iPad 首次回调超时后同提交重跑通过，未据此认定根因修复。Compose 只在搜索/发现的四行追加取消行为子范围；独立网页登录窗口、任意 Java 网络和完整原生交互仍有边界。[验收详情](VALIDATION.md#书籍搜索与发现的实际取消)。

[2026-12-05 全域复核](audit/REVIEW-20261205.md)按 23 域重新核对当前实现、第 81–99 轮证据及 41 个固定上游引用，纠正自定义 RSS、七类 AUTO 和规则订阅搜索/删除的过时缺项。该次复核时为 26120503，仅更新文档和草稿文档附件，没有新二进制或新增功能/设备验收。媒体阅读器、后台持久任务、私密内容及完整平台交互仍缺，按完整流程重估约 95–160 轮；后续 26120504 完成搜索/发现实际取消子范围，26120505 完成发现分类缓存与刷新，26120506 接通书源校验取消及安全保存。旧报告和下列各版本说明是当时范围，后续完成情况以最新覆盖表和版本验收为准。

构建 26120503 对照固定 MD3 `RuleSubViewModel`、`RuleSubScreen`、`RuleSubscriptionRepository`、`RuleSubDao` 与 `RuleSub`。上游编辑复制名称/地址/类型，保存前查地址并插入单条，仓库更新指定记录；新版按自身模型在事务中重读当前数据，只合并实际编辑字段，保留并发元数据并拒绝字段冲突、已删目标和身份歧义。新增分配无冲突标识；排序/编号保留当前记录并拒绝过时共同顺序，普通网络书源导入与订阅保存原子完成。1798 项前端/JVM、3 项 Rust、WebKit 18 的 18 个运行时场景、iPhone/iPad 各 24 项原生检查及 ARMv7 七份系统 ZIP/恢复重启通过。仅补编辑和排序子范围，动态脚本、后台调度与完整平台交互仍有边界。[验收详情](VALIDATION.md#规则订阅编辑与排序并发保护)。

构建 26120502 对照固定 MD3 `RuleSubViewModel`、`RuleSubScreen`、`RuleSubscriptionRepository` 和 `RuleSubDao`，增加名称/地址搜索、当前可见项全选/反选及确认删除。上游删除相交于可见项和已选 ID；新版使用稳定订阅标识，在确认事务中重新检查查询、完整记录快照及身份唯一性，保留隐藏/未选/新增/已变化记录，显示实际删除和跳过数。单条删除也确认，旧书源预览使用原子导入并拒绝失效订阅。1787 项前端/JVM、3 项 Rust、Linux WebKit 18、iPhone/iPad 各 23 项原生检查与 ARMv7 七份系统 ZIP/恢复重启通过。只追加列表行为子范围；编辑与排序的并发保存保护另列，不声明整页等价。[验收与平台边界](VALIDATION.md#规则订阅搜索与所选删除)。

构建 26120501 对照固定 MD3 `BaseAssociationViewModel`、`ImportHttpTtsViewModel`、`HttpTTS` 和 `HttpTTSDao`，增加 HTTP 朗读规则 AUTO 导入。上游按 ID 查找，预选缺失或 `lastUpdateTime` 更晚的项；新版明确安全整数 ID 与字段校验，使用独立规则模型保存定义，支持查看、确认删除与自身备份。未知字段和语音/情绪目录草稿保留；未实现 HTTP 合成播放，不把定义保存视为播放能力。1764 项前端/JVM、3 项 Rust、Linux WebKit 18、iPhone/iPad 各 22 项原生检查与 ARMv7 七份自身系统 ZIP/恢复重启通过。仅追加规则导入行为子范围。[验收与平台边界](VALIDATION.md#http-朗读规则订阅)。

构建 26120410 对照固定 MD3 `BaseAssociationViewModel`、`ImportTxtTocRuleViewModel`、`TxtTocRuleDao` 和 `TxtTocRule`，接入 TXT 目录规则 AUTO 识别与原子导入。上游比较调用 `it != source`，但实体 `equals` 只比较 ID，因此已有同 ID 规则不预选，不能解释为按内容变化预选。新版接受 `rule` / `chapterRule` 并规范化为自身模型；订阅要求安全整数 ID，明确拒绝缺失和超范围值。保留本地状态/扩展字段，分卷字段保存但不宣称已执行。1723 项前端/JVM、3 项 Rust、Linux WebKit 18、iPhone/iPad 各 21 项原生检查，以及 ARMv7 候选六份和最终包五份自身系统 ZIP/恢复重启通过。仅追加 TXT 订阅行为子范围；TTS 自动类型、动态脚本、后台调度与完整分卷解析独立推进。[验收与平台边界](VALIDATION.md#txt-目录规则订阅)。

构建 26120409 对照固定 MD3 BaseAssociationViewModel、ImportThemeViewModel 和 ThemeConfigStore，增加 themeName 标识的主题 AUTO 识别、精确名称比较、新增/变化项预选与确认导入。新版验证整份同类 JSON，拒绝混合/歧义；同名首项原位更新，新项追加，保留本地未知字段且不切换当前主题，事务重查订阅配置并记录实际写入数。

1691 项前端/JVM、3 项 Rust、Linux WebKit 18、iPhone/iPad 各 20 项、ARMv7 五份自身系统 ZIP/恢复重启通过。仅追加订阅的主题行为子范围；TXT、TTS 自动类型、动态脚本及后台调度另列。[验收与平台边界](VALIDATION.md#主题规则订阅)。

构建 26120408 对照固定 MD3 BaseAssociationViewModel、官方及 MD3 ImportDictRuleViewModel/DictRule，增加 showRule 标识的词典 AUTO 识别、按名称比较、新增项预选与确认导入。新版验证整份同类 JSON，拒绝混合/歧义；默认保留已有启用/顺序，未知字段与 AUTO/稳定 ID 保持，事务重查订阅配置并记录实际写入数。

1657 项前端/JVM、3 项 Rust、Linux WebKit 18、iPhone/iPad 各 18 项、ARMv7 五份自身系统 ZIP/恢复重启通过。仅追加订阅的词典行为子范围；主题、TXT、TTS 自动类型、动态脚本及后台调度另列。[验收与平台边界](VALIDATION.md#词典规则订阅)。

构建 26120407 对照固定官方 RuleSub/RuleSubActivity，以及 MD3 RuleSub、RuleSubScreen、BaseAssociationViewModel 和 OnLineImportViewModel，增加 AUTO 订阅的书源、RSS 规则源及替换规则识别。官方实体注释与实际分发数字不一致，以实际 0/1/2 分发为准；MD3 AUTO=3 进入通用在线导入并按首项标识判断。新版检查整份同类对象或数组，拒绝歧义、混合与未知内容，复用各类型验证和冲突策略。

确认前零写入，确认时事务重查订阅配置，保留 AUTO、稳定 ID 与同时编辑的元数据，按实际选择计数。1633 项前端/JVM、3 项 Rust、Linux WebKit 18、iPhone/iPad 各17项、ARMv7 五份系统 ZIP/恢复重启通过；只为 RuleSubRouteScreen/RuleSubScreen 增加此行为子范围，未标整页等价。主题、词典、TXT、TTS 等类型及动态脚本、后台调度另列。[验收与平台边界](VALIDATION.md#规则订阅自动识别)。

构建 26120406 对照固定官方 ReadRssViewModel/ReadRssActivity 与 MD3 ReadRssViewModel、RssReadWebController、RssReadRouteScreen、VisibleWebView，增加受限富文本正文和标准 RSS/Atom 富摘要。上游保留 HTML 并可注入样式或脚本；新版同时保存纯文本和经过净化的富结构，通过受限元素渲染，按最终响应解析资源，显式打开链接并隔离公开图片请求。

收藏、历史和自身 ZIP 保留富结构，取消或失败保护原快照。24 项新增回归、1606 项前端/JVM、3 项 Rust、Linux WebKit 18、iPhone 与 iPad 模拟器各 16 项，以及 ARMv7 五份系统 ZIP/恢复重启和离线正文通过。Compose 只在 RssReadRouteScreen 追加正文行为子范围；VisibleWebView、任意样式/脚本、导航拦截、认证/解密图片和媒体阅读器未标等价。[验收与平台边界](VALIDATION.md#rss-富文本正文)。

构建 26120405 对照固定官方 RssArticlesFragment、五个文章适配器及其布局、RssSource，以及 MD3 RssArticlesCompose/SortViewModel，增加每源五种文章布局、公开图片规则与标准 RSS/Atom 图片解析。官方 articleStyle 为 0–4，固定 MD3 映射为 0–3；新版独立保存 0–4，缺省引用合法已有值，主页和搜索共用。保留摘要及新版文章快照，不声明旧适配器尺寸或整页视觉等价。

公开图片懒加载使用无来源认证头/Cookie的独立请求，取消释放临时图片，单张有界且不持久缓存；收藏/历史和自身 ZIP 保留地址。需认证或解密的图片、HTML/JS 注入与媒体阅读器单列。固定 RSS 未发现 readStyle 字段；enableReadRecord 在实体存在，但未发现 RSS 消费路径，因此没有新增推测的阅读开关。21 项新增回归、1582 项前端/JVM、3 项 Rust、15 项 iPad 模拟器、Linux WebKit 18 和 ARMv7 五份系统 ZIP/恢复重启通过。Compose 只追加布局、图片及编辑子范围。[验收与平台边界](VALIDATION.md#rss-文章布局与图片规则)。

构建 26120404 对照固定官方 RssSource、SourceLoginActivity/ViewModel、Rss 和 MD3 SourceLoginSheets，增加 RSS 主动登录、独立会话、Cookie 开关、清除及响应检查。打开和保存零执行，动态界面显式加载；成功才提交会话，按源标识和地址隔离，并保护取消、源变更及并发结果。列表/正文 HTTP 错误也可由登录检查处理，远程库保持无认证请求。

新版登录头参与订阅请求，URL 显式头优先；这与固定上游 RSS AnalyzeUrl 的 hasLoginHeader=false 路径存在明确取舍。Cookie 由本源可备份状态管理，原生重定向逐跳处理；原生网页登录仍使用共享网站存储。新版页面和操作按钮不代表 MD3 底部表单布局、所有回调/日志及完整 VM 语义等价。21 项新增回归、1561 项前端/JVM、3 项 Rust、14 项 iPad 模拟器和 Linux WebKit 18 通过；ARMv7 登录、取消、清除及七份系统 ZIP 已验。[验收与平台边界](VALIDATION.md#rss-登录与会话)。

构建 26120314 对照固定官方 RssSourceEditActivity/ViewModel 和 MD3 RssSourceEditScreen/ViewModel，新增独立源模型的新建/分栏编辑/校验/保存。更改地址需要确认并保留稳定标识、未知字段、顺序及原来源文章快照；单事务处理重复地址、并发字段冲突和删除，取消不写入。保存只校验配置，网络执行沿用现有 RSS 运行时。

34 项新增回归、1471 项前端/JVM、另 2 项原生取消测试、五视口四栏目/真实键盘和 ARMv7 六份 ZIP/恢复重启通过。Compose 仅为 RssSourceEditScreen 增加行为子范围；新版四栏目、直接字段和顶部保存不代表原版卡片/底部编辑面板或整页视觉等价。登录、Cookie、媒体、完整调试及其他源编辑工具仍保留。[验收及平台边界](VALIDATION.md#rss-源新建与规则编辑器)。

构建 26120313 对照固定官方 BaseSource、AnalyzeUrl、Rss/RssSource 与 MD3 AnalyzeUrl，复用已有沙箱与 HTTP 桥接，贯通源请求头、URL method/body/header 及脚本显式头。完整请求用于浏览/搜索/分页/正文，按请求摘要区分相同地址的 POST 页；浏览器受限头和未知选项明确报错，原生 Referer 实际传输通过。

33 项新增回归、1437 项前端/JVM、另 2 项原生取消测试、浏览器五视口/真实键盘/请求读回与 ARMv7 六份 ZIP/恢复重启通过。Compose 只为文章列表与正文两行补充请求行为子范围，不宣称整页视觉等价。Cookie/session、登录、代理、媒体、完整编辑调试继续保留。[验收及平台边界](VALIDATION.md#rss-请求选项与请求头)。

构建 26120312 对照固定官方 RssSortActivity/ViewModel、Rss、AnalyzeUrl 与 MD3 RssSortRouteScreen/Screen/ViewModel、RssArticlesViewModel。新版配置非空 searchUrl 的源进入独立搜索结果页；输入与已提交查询分离，编码关键词并绑定分页游标，保留浏览分类和源/文章身份。沿用已有沙箱、列表/正文及收藏历史流程，停止/新查询/换源/清除/关闭取消并隔离迟到结果。

32 项新增回归、1404 项前端/JVM、另 2 项原生取消测试及最终 CI 四作业通过。浏览器五视口/键盘/中文和特殊字符端到端请求、ARMv7 搜索/分页/重试/取消、六份系统 ZIP/完整恢复重启及离线正文通过。Compose 仅在文章列表、分类路由与搜索输入三行追加行为子范围；独立结果页属于新版界面取舍，不标原底部面板或整页视觉等价。请求选项/请求头、登录、媒体、编辑调试继续保留。[验收与平台边界](VALIDATION.md#rss-源内远程文章搜索)。

构建 26120311 对照固定官方及 MD3 的 AnalyzeUrl、Rss 与 RssParserByRule，新增 HTTP(S) 页码表达式、分页选项、整段地址脚本及 PAGE 请求流程。复用现有沙箱，游标保留页码与模板，重复/重定向/空页/无新增文章停止并限制 20 页、1000 篇；失败重试同页，脚本/列表 HTTP 取消及原始源身份保持。

新增 29 项回归并替换 1 项旧拒绝用例；1372 项前端/JVM、另 2 项原生取消测试及四项 CI 作业通过。浏览器五视口/键盘、ARMv7 最终包/系统源导入/六份 ZIP/完整恢复重启与离线正文通过。仅追加文章列表与分类页两行子范围，未标整页等价；该版远程搜索、登录/请求头、媒体及编辑调试继续保留；后续 26120312 完成上述远程搜索子范围。[验收与平台边界](VALIDATION.md#rss-动态地址与-page-分页)。

构建 26120310 对照固定官方和 MD3 的 RssSourceExtensions、RssSortActivity/RouteScreen/ViewModel，新增静态与现有沙箱脚本生成分类、分类文章加载、刷新与失败重试。原始源地址保持身份，分类地址只用于请求；同名项区分、重复地址去重、空配置回退、100 项/64 Ki 字符上限及切换取消通过。

30 项新增回归、1344 项前端/JVM 测试、另 2 项原生取消测试和最终 CI 四作业通过。浏览器五视口/真实键盘/离线收藏、ARMv7 系统源导入/分类与取消/六份系统 ZIP/恢复重启通过。Compose 仅追加分类路由、分类页和文章列表三行子范围，未标整页等价。动态地址/PAGE、远程搜索、登录/请求头、媒体/注入和编辑调试继续保留；[验收与平台边界](VALIDATION.md#rss-分类选择)。

构建 26120309 对照固定官方和 MD3 的 Rss、ReadRssViewModel 与 RssSource，新增 HTTP(S) 文本正文规则、单个下一页和显式多页列表，最多 20 次正文页面请求、2 Mi 字符。正文独立保存到现有收藏/历史，保留摘要、日期及用户编辑信息；停止/关闭/换文章取消，失败可重试且不保存部分成功。标准 RSS/Atom 摘要保持。

27 项新增回归、1314 项前端/JVM 测试、另 2 项原生取消测试和最终 CI 四作业通过。浏览器五视口/真实键盘/离线收藏、ARMv7 系统源导入/最终包正文/七份系统 ZIP/恢复重启通过。CSV 仅在 RssReadRouteScreen 追加文本正文子范围，不标整页等价；该版分类、动态地址、登录/请求头、媒体/注入和编辑调试仍未实现；后续 26120310 完成上述分类子范围。[验收与平台边界](VALIDATION.md#rss-文章正文规则)。

构建 26120308 对照固定官方和 MD3 的 RssParserByRule、RssSource 与 RssParserDefault，新增 HTTP(S) 自定义文章列表执行。复用现有 CSS、XPath、JSONPath 和沙箱 JavaScript，提取标题、日期、摘要、链接与下一页；支持逆序、相对地址、去重和循环停止，最多 20 页/1000 篇。浏览器与原生请求均可取消，换源等操作隔离迟到结果；文章日期进入新版收藏、历史和自身备份。

27 项新增回归、1287 项前端/JVM 测试、另 2 项原生 HTTP 取消测试和最终 CI 四作业通过。五视口/真实键盘、ARMv7 系统源文件导入、升级、六份完整系统 ZIP 和重启通过。CSV 仅在 RssScreen、RssArticlesPage、RssArticleItem 追加本轮子范围，不标整页等价。该版 PAGE 动态地址、分类、登录/请求头、内容页、图片/媒体/注入及编辑调试仍未实现；后续 26120309 已完成上述文本正文子范围；[验收与平台边界](VALIDATION.md#自定义-rss-文章列表规则)。

[2026-12-03 全域复核](audit/REVIEW-20261203.md)核对固定上游、当前实现和最近 19 个功能版本，纠正远程目录、本地扫描/ZIP、分组封面及详情原文上传的过时缺项。该轮仅更新文档，当时产品为 26120307，没有重跑测试或新增设备验收；功能域状态、剩余计划及平台边界见报告。后续 26120308 已完成上述自定义 RSS 列表子范围。

构建 26120307 参考固定 MD3 的 bookshelfShowLatestChapter=true、BookshelfConfigSheet 开关和 BookItem 的最新章节分支。新版用默认开启的独立偏好控制普通/紧凑/组内列表的最后已保存章节，保留当前章节、进度、作者和简介；不取网，不扩展网格和文件夹封面预览。

17 项新增回归、1260 项本地测试、最终 CI、五视口 30 次检查和真实键盘、ARMv7 升级/六份完整系统 ZIP/重启通过。CSV 仅在 BookItem 和 BookshelfConfigSheet 既有范围追加最新章节显示子范围，其他行保持；不标整页等价。[验收](VALIDATION.md#最新章节显示设置)。

构建 26120306 修复新版书卡的滑动/点击区分：抬起时检查位移，取消与第二触点抑制兼容点击，长按与上下文菜单去重，保留后续点击及键盘激活。该修复来自公开样本的真实输入复现，不增加上游格式兼容或整页等价范围。

10 项新增回归、1243 项本地测试、浏览器真实事件红绿对照与五视口 15 检查、ARMv7 旧版/新版同手势对照及五份完整系统 ZIP 通过。CSV 仅在 BookItem 既有范围追加此次触控修复，其他行保持。[验收](VALIDATION.md#书架滑动与点击区分)。

构建 26120305 对照固定 MD3 的 bookshelfListIntroBelowContent=false、BookshelfConfigSheet 位置开关及 BookItem 的 columnContent/bottomContent 分支。新版默认列内，可切换普通/组内列表的底部整宽简介，沿用安全文本及行数配置；不复制上游玻璃卡片装饰，不改书籍数据。

16 项新增回归、1233 项本地测试、五视口 40 检查和真实键盘、ARMv7 升级/七份系统 ZIP/重启通过。CSV 只追加 BookItem 与 BookshelfConfigSheet 的简介位置子范围，前轮其他范围保持；不标整页等价。[验收](VALIDATION.md#书架简介位置)。

构建 26120304 对照固定 MD3 的 showBookIntro=false、普通非紧凑列表条件、0–10 行配置与 BookItemIntro。新版独立默认关闭，默认 3 行，显式全部；安全转换已有简介，不取网、不改原文。保留段落，不复制上游的状态装饰过滤或单行摘要格式。整卡底部位置和其他卡片标签仍未迁移。

21 项新增回归、1217 项本地测试、五视口 40 检查与实际键盘、ARMv7 升级/七份系统 ZIP/重启通过。CSV 精确追加 BookItemIntro 和 BookshelfConfigSheet 简介子范围，保留其他已验范围，不标整页等价。[验收](VALIDATION.md#书架简介预览)。

构建 26120303 对照固定 MD3 `BookshelfSettings.showTip=false`、`BookshelfConfigSheet` 显示类型开关及 `BookItem` 封面角标。新版采用独立默认关闭设置，仅按当前支持的 TXT/EPUB/online 类型显示，不把旧媒体标记视为专用阅读器已支持。列表/紧凑/网格/组内和横排预览一致，组合分组封面保持组语义。

18 项新增回归、1196 项本地测试、五视口 35 次布局与实际键盘、图片封面截图、ARMv7 升级/布局切换/七份系统 ZIP/重启通过。CSV 只追加配置页类型子范围，保留此前有效范围，不标整页等价。[验收](VALIDATION.md#书架书籍类型标签)。自定义/书源标签、媒体阅读器和全部卡片装饰继续保留。

构建 26120302 对照固定 MD3 `BookshelfSettings.hideEmptyGroups`、`BookshelfConfigSheet` 入口及 ViewModel 的 `hiddenGroupIdsFlow` / `computeHiddenGroupIds`。新版使用独立默认关闭偏好以保留已有空组显示；开启后按实际成员过滤，搜索无匹配不算空组，标签和两种文件夹入口一致，当前组失效后回退，空书库保留稳定入口。手动隐藏和现有智能/系统分组规则继续生效，不改写分组或归属。

16 项新增回归、1178 项本地测试、五视口 15 次布局和真实键盘、浏览器编辑归属/删除最后一本书、ARMv7 升级/归属往返/八份系统 ZIP/重启通过。自身完整 ZIP 与忽略布局恢复已验。CSV 仅在配置页已有范围后追加空组显隐，不标整页等价。[验收](VALIDATION.md#隐藏空分组与动态显隐)。私密授权、标签规则、后台更新及全部布局装饰继续保留。

构建 26120301 对照固定 MD3 `BookshelfConfigSheet` 的 `sort_order`、`BookshelfRepository.sortBooks`、ViewModel 的分组排序流和降序手动保存。新版增加独立默认/升序/降序偏好；默认用于保留各模式既有体验，显式方向只在置顶和非置顶内部应用。标签、组内列表、组合和横排预览共用方向，手动降序保存不倒写视图切换，不跨置顶边界，保留筛选外位置与最新内容。

20 项新增回归、1162 项本地测试、18 组模式方向、五视口 15 次布局、真实键盘/指针和 ARMv7 升级/七份系统 ZIP/重启通过。完整自身备份及忽略布局恢复已验。CSV 仅在配置页原有横排范围后追加排序方向子范围，不标整页等价。[验收](VALIDATION.md#书架排序方向与分组预览)。私密组、标签规则、后台队列、边缘自动滚动和全部布局细节继续保留。

构建 26120207 对照固定 MD3 `BookGroupItemHorizontalCovers` 和 `BookshelfConfigSheet` 的横排样式及 1–10 张封面设置。新版采用独立标题按钮进入组、独立书籍封面直接阅读，保留当前筛选、置顶、分组排序和准确本数，短组空槽不可聚焦。窄屏保留可操作封面宽度并在行内滚动；未复制 MD3 卡片全部装饰或长按管理，组合模式的自定义分组图片不替代横排书籍按钮。

13 项新增回归、1142 项本地测试、五视口 20 次布局与真实键盘、ARMv7 升级/六份系统 ZIP/重启通过。阅读返回保留纵向和行内横向滚动及焦点，自身备份与忽略布局恢复已验。CSV 只更新横排组件及配置页的这个子范围，不标整页等价。[验收](VALIDATION.md#文件夹横排封面与直接阅读)。私密组、标签规则、后台更新和全部布局细节独立保留。

构建 26120206 对照固定官方 style2 `BooksAdapterGrid`、`BooksAdapterList`、`BookshelfGroupItem` 和三个分组布局，以及 MD3 `BookGroupCover`、`BookGroupItemGrid/List`。新版实现自定义图片优先、按当前筛选与分组排序的前四书组合、空组、本数和列表/紧凑/网格入口，进入和返回保留筛选、滚动与焦点。MD3 的封面角标在新版采用独立可读本数；横排封面、沉浸模式和全部装饰配置没有迁移，不标整个组件等价。

22 项新增回归、1129 项本地测试、五视口 25 次检查与真实键盘、ARMv7 升级/六份系统 ZIP/重启通过。组合图由现有新版数据计算，不新增旧格式输出或映射。CSV 仅更新三个布局及三个 Compose 组件的本轮子范围。[验收](VALIDATION.md#文件夹组合封面与计数)。私密组、标签规则和后台更新仍独立保留。

构建 26120205 对照固定官方 `GroupEditDialog`、`BookGroup` 和 `dialog_book_group_edit`，以及 MD3 `GroupEditSheet`、`groupResetCoverAction`、`BookGroupCover` 和 `GroupManageSheet`。官方选择与移除只修改草稿，确认后写入；固定 MD3 对已有组的重置通过 `clearCover` 立即保存，新组仅清草稿。新版明确采用选择/移除后确认保存，不能声称两种上游行为完全等价。

新版以本地 data URL 保留原图，限定 PNG/JPEG/WebP、5 MiB 和 4096 像素，实际解码、错误回退、取消隔离及失败草稿保留已验证。自有完整备份包含图片，排除或忽略封面恢复按分组 ID 保留本机图片。1107 项本地测试、五视口 25 次布局、键盘/长列表、ARMv7 系统选择与十份 ZIP 验收通过。CSV 只补分组编辑、重置及自定义分组图片显示子范围；默认四书组合封面、完整文件夹布局、私密组和标签规则仍未等价。[验收](VALIDATION.md#分组封面与文件夹显示)。文件夹默认组合封面与计数由后续 26120206 补齐。

构建 26120204 对照固定官方 `RemoteBookActivity` 的 `menu_help/menu_log`、`webDavBookHelp.md`、`AppLog` 和 `AppLogDialog`。官方对话框提供实时列表、详情、确认清空和导出，远程帮助具有首次显示记忆。固定 MD3 `RemoteBookViewModel` 写入共享 `AppLog`；`AppLogSheet` 只在打开时加载列表，提供详情和直接清空，没有清空确认、导出或实时订阅，固定 `RemoteBookScreen` 也没有相同的帮助/日志菜单。这些差异已按固定源码核对，不把 MD3 功能扩大描述。

新版在远程书籍顶部提供独立帮助和日志，按本机最近 200 条保存并实时更新，支持筛选、详情、确认清空和当前筛选导出。日志只含脱敏标签和分类结果，上传/删除的请求停止与最终复核分开；日志和帮助记忆不随书库备份/恢复。1086 项本地测试、五种浏览器视口以及 ARMv7 系统日志保存、升级/重启/六份自身 ZIP 已验。浏览器仅确认 Blob 内容，实际文件保存未通过；页面已明确要求在下载列表确认。CSV 仅更新官方远程帮助/日志、共享清空/导出及日志行子范围，以及 MD3 日志列表/详情子范围，未标全局日志或整页等价。[验收](VALIDATION.md#远程书籍帮助与操作日志)。书架分组封面选择/预览/确认/移除与自身持久化已由后续 26120205 补齐。

构建 26120203 对照固定官方 `RemoteBookActivity.startRead`、`RemoteBookViewModel`、`RemoteBookWebDav`，以及 MD3 `RemoteBookRouteScreen` 的下载确认、`ShowArchiveEntries`、`ImportArchiveConfirmed` 和对应 ViewModel。上游下载缺失包后按成员选择，新版先独立确认并有界下载，再复用成员多选、新副本确认和结果；保留已有书库、原始成员与归档来源，凭据不进入书籍来源。

50 MiB 下载限额、请求级进度/取消/重试和迟到隔离贯通浏览器流与原生 Rust；下载后复用有界 ZIP 解压及自身备份。1067 项本地测试、5 项 Rust 网络测试、五种浏览器视口和 ARMv7 实际网络/解压取消/升级/重启/六份系统 ZIP 已验。CSV 只补官方共用 `activity_import_book.xml`，以及 MD3 `RemoteBookRouteScreen` 和 `RemoteBookItem` 的远程 ZIP 子范围，整页及其他平台未标等价。[验收](VALIDATION.md#远程-zip-下载与成员导入)。远程帮助与操作日志已由后续 26120204 补齐；后台队列和其他格式独立保留。

构建 26120202 对照固定官方 `BaseImportBookActivity.onArchiveFileClick`、`ArchiveUtils`、`LocalBook.importArchiveFile`，以及 MD3 `ImportBookRouteScreen` 的成员列表/确认效果与 ViewModel 对应处理。上游按文件名寻找已有书并选择单成员，新版使用筛选、多选、独立确认及新的书架副本，已有书、进度和源 ZIP 保持；成功副本保存原始成员和归档来源。路径、大小、结构与 CRC 在有界 Worker 中校验，取消终止解压，失败重试和继续不重复已完成项。

1039 项测试、五视口 ZIP 页面及 ARMv7 实际系统选择、在途取消、升级、重启和六份自身 ZIP 已验。大成员自身备份/恢复及原始文件校验减少内存复制，保留既有内容筛选与加密行为。CSV 仅补官方 `activity_import_book.xml` 和 MD3 `ImportBookRouteScreen` 的 ZIP 成员子范围，保留目录分组等历史结论；整个页面及其他平台仍未等价。[本地 ZIP 验收](VALIDATION.md#本地-zip-成员导入)。远程 ZIP 下载及成员导入已由后续 26120203 完成；RAR/7z、后台队列及媒体阅读器独立保留。

构建 26120201 对照固定官方 `ImportBookActivity.onClickSelectBarMainAction/alertDirectoryGroup` 和 `ImportBookViewModel.addToBookshelf`：当前非递归目录至少两项时，询问是否按目录建组，默认不勾选，仅成功书籍入组。新版将选项放在批次确认页，允许修改名称，同名须更名或取消分组；首个成功副本与新组同事务提交，重试和继续复用本批次组。新版随机标识不继承旧位掩码容量限制；目标组被删除/改名或发生竞争时明确失败，已有书及源文件保持。

固定 MD3 的本地导入页和 ViewModel 未发现对应建组入口，因此只更新官方 `activity_import_book` 主操作的这个子范围，不把整页或 MD3 标为等价。1011 项测试、五视口浏览器及 ARMv7 真实目录、取消/重试、升级、重启和六份自身 ZIP 已验。[目录分组验收](VALIDATION.md#目录导入分组)。本地 ZIP 成员子流程已由后续 26120202 完成；RAR/7z、其他格式和后台能力继续独立保留。

构建 26120104 对照固定官方 `ImportBookActivity.alertImportFileName`、`LocalBook.analyzeNameAuthor`，以及 MD3 `ImportBookContent` 的菜单、`ImportBookScreen` 的编辑确认、`ImportBookViewModel` 的保存与 `LocalBook` 解析。新版提供独立规则偏好，保留 `src` 输入与 `name`/`author` 输出语义，补充公开预览、错误/超时回退和有限额的独立 Worker/VM，不开放书源宿主接口。EPUB 内置书名/作者分别优先；单文件、目录及远程新副本共用规则，原文件与旧书保持。

989 项本地测试、五视口浏览器及 ARMv7 实际配置、三类导入、失败重试、取消预览、重启和六份自身系统 ZIP 已验。CSV 只更新官方导入文件名菜单，以及 MD3 菜单组件和规则编辑所在页面的对应子范围；整页未等价。新版没有新增旧偏好映射或旧格式输出。详见[文件名规则验收](VALIDATION.md#文件名解析规则)。目录导入分组由后续 26120201 完成；MD3 不存在的对应入口不标为已迁移。

构建 26120103 补齐本地目录选择、递归扫描和确认批量导入。[2026-11-30 全域复核](audit/REVIEW-20261130.md)仍是历史快照，23 个功能域的其他缺项继续保留。

本版对照固定官方 ImportBookActivity/ImportBookViewModel 和 MD3 ImportBookScreen/ImportBookViewModel 的目录导航、扫描、名称筛选、三种排序、选择和入架。新版以临时只读目录会话、稳定相对路径和独立书架副本实现；确认清单、逐项结果、失败重试和取消保持原文与已有数据。原版按目录建组、文件名脚本、保存位置、删除及压缩包等仍保留缺项，不将局部流程标成整页等价。

952 项本地测试、生产构建、五视口浏览器页面及 ARMv7 真实系统目录授权/递归/混合批次/取消/重启/自身 ZIP 已验。浏览器采用页面内生成的公开文件样本，真实目录选择器未验；iOS/ARM64 仅编译和产物核验。详见[目录导入验收](VALIDATION.md#本地目录扫描与批量导入)。文件名规则已由后续 26120104 独立验收，目录分组由 26120201 独立验收。

26120102 对照固定官方 RemoteBookWebDav.upload/hasRemoteBook/delete、BookInfoActivity 的目标检查与覆盖确认，以及 MD3 BookInfoViewModel.uploadBook 和 RemoteBookWebDav。新版独立服务器与本地副本模型保存可校验原始 TXT/EPUB；详情选择目录/文件名，检查后确认创建或覆盖。创建与覆盖分别使用 If-None-Match 和强 ETag/If-Match，避免确认后发生竞争仍静默覆盖。无可靠版本的服务器拒绝覆盖和删除，不将编辑正文转换成伪原始 EPUB。

远程删除在目录内独立确认，逐项结果、未完成项重新检查、真实取消与读取复核保持本地副本/原文/进度/书签/记录。取消不表示回滚远端写入，未知结果明确展示。25 项新增回归、五视口/键盘/辅助树及 ARMv7 升级、实际读写、冲突/取消/重试、重启和自身系统 ZIP 已验。精确库存只补官方上传菜单与 MD3 远程页面的删除子范围，整页仍未等价。帮助/日志已由后续 26120204 补齐；后台持久队列和其他格式保留。见[上传与删除验收](VALIDATION.md#远程书籍上传与删除)。

26113008 的目录/配置/单书导入和 26120101 的多选/批量前台导入继续保留已有验收。没有新增上游旧来源字段、旧 Server 表映射或旧备份格式要求。

审查更新：2026-12-02。项目为 Tauri 2 重写，未将 Android/Kotlin 工程包装为网页。

上游用于功能和外观参考。新版数据模型独立设计，旧书库需要继承时再做专门的数据转换；原版格式导出、双向恢复和字段等价不再作为迁移目标。以下已有格式处理和测试属于实现记录，不要求据此继续增加兼容层。

| 上游 | 固定提交 |
| --- | --- |
| [LegadoTeam/legado](https://github.com/LegadoTeam/legado) | `330e606c4d57e08adc056ff8ab7a4132c784da9a` |
| [HapeLee/legado-with-MD3](https://github.com/HapeLee/legado-with-MD3) | `222978c5d00aec0f285610e6f3ed0d0936596743` |

构建 26113007 对照固定官方 `ReadRecordActivity.initData` 的全库摘要与查询结果分离，以及 MD3 `ReadRecordScreen` 的日期选择/清除和 `SummarySection`、`ReadRecordViewModel` 的日期条件。MD3 当日摘要依赖已按查询和日期过滤的详情；新版从原始时段按可靠本地开始日过滤，再用既有显示身份分组，当日摘要跟随文字搜索。全库概览和热图保持独立。新版不拆跨午夜时段，也不把上游每日详情、最新记录和时间线混为同一数据集。日期下禁用整组编辑和删除，清除筛选后沿用既有确认语义；没有新增按日删除或可编辑时间线。见[阅读记录按日筛选验收](VALIDATION.md#阅读记录按日筛选)。

构建 26113006 对照固定 MD3 的 `ReadRecordScreen` 日历面板、`ReadRecordViewModel` 和 `HeatmapScale`。上游次数是搜索结果中按日分组的 `ReadRecordDetail` 行数，详情表以设备、书名、作者和日期为主键；新版次数采用全库有可靠开始日期的原始时段数。同书同日多段在新版可大于一次，两种口径不能互换。新版按本地开始日累加小数秒，不拆分跨午夜时段；次数与时长使用各自峰值。主菜单默认次数，概览仍固定时长。上游选择/清除日期可影响列表，本版的日期控件只读。见[阅读次数与时长热图验收](VALIDATION.md#阅读次数与时长热图)。

构建 26113005 对照固定 MD3 的 `GetReadRecordOverviewUseCase`、`ReadRecordOverviewScreen` 和两列 `StatsGridCard / StatCell`。上游阅读本数按周期内书名和作者分组；在读数取匹配阅读汇总的组，读完数另按章节位置判断，两者可能重叠。新版沿用已有显示身份分组、唯一最近书架副本与书架状态，已读优先，已读和在读互斥；不从旧章节或位置推断状态。离架、未读和无法确认的组只计阅读本数，日期未知只进总模式。浏览器五视口和 ARMv7 升级、状态变更、重启及四份新版系统 ZIP 已验。见[阅读本数与书架状态验收](VALIDATION.md#阅读本数与书架状态)。

构建 26113004 对照固定 MD3 的 `ReadRecordOverviewScreen.ReadingCalendarCard`、`CalendarDayCell` 与 `GetReadRecordOverviewUseCase.dailyTopBookMap`。日历在所有周期显示参考月份，按周日开头保留完整周，每天取最长单条原始时段，而非同书当天累计值。新版补充秒数、开始时间、ID 的稳定并列顺序；沿用显示名和作者，仅取确切书架副本或保存/默认封面。日期选择、完整文字、键盘、读屏、联网限制和排行返回已验证。778 项测试、浏览器五视口及 ARMv7 升级、重启、四份新版系统 ZIP 通过；私密条目授权尚未迁移。见[月度阅读日历验收](VALIDATION.md#月度阅读日历)。

全库热图对照固定 MD3 的 `HeatmapCard`、`HeatmapCalendarSection`、`rememberDateRange` 和 `HeatmapScale`。概览使用全库逐日时长，不随当前周期改变，无修改记录的格子操作。依固定实现，起点为最早记录日减一自然月，终点为最后有数据日；按周一对齐，用零值和四个正值等级。新版按可靠本地开始日期汇总原始小数秒，以最多 26 周的页面支持长跨度，增加逐日日期输入和可读数值。浏览器五视口和 ARMv7 实测；独立菜单的次数模式见上项。概览详见[全库阅读时长热图验收](VALIDATION.md#全库阅读时长热图)。

阅读时长前十对照固定 MD3 的 `GetReadRecordOverviewUseCase` 和 `ReadRecordOverviewScreen.TopReadingListCard`：只显示当前周期有记录的分组，按总时长取十项。新版沿用阅读记录的显示书名、作者、封面和副本打开规则；同分再用最近开始时间和稳定组顺序区分。离架书只预填搜索，返回保留排行位置和下层列表选择。浏览器五种视口与 ARMv7 已验证周期边界、正文打开、删除和恢复。MD3 私密条目的授权、遮罩和读屏隐藏未迁移。见[阅读时长排行验收](VALIDATION.md#阅读时长排行)。

构建 26113001 的全库阅读时长分布对照固定 MD3 `ReadRecordCharts.kt/ReadingTimeBarChartCard`、`ReadRecordOverviewScreen` 和 `GetReadRecordOverviewUseCase`：限定周期按日或月补齐全部分桶，总模式无柱图。新版直接共用周期摘要的原始时段汇总，以可靠开始时间的本地日期归桶，不跨日拆分；未知日期只保留在总计。采用分钟/小时向上取整的轴、零值基线和最小正柱，补充可换行的原生逐项选择控件以支持键盘与读屏。733 项测试（12 项新增）；浏览器五视口和 ARMv7 升级、重启、三份新版系统 ZIP 恢复已验。该版本不含排名、热图和读完/在读数。见[阅读时长分布验收](VALIDATION.md#阅读时长分布)。

构建 26112922 的全库周期概览对照固定 MD3 的 `ReadRecordOverviewScreen.PeriodSelector`、`DateNavigator`、`ReadRecordOverviewViewModel` 与 `GetReadRecordOverviewUseCase.getPeriodRange`。采用日、周、月、年、总和上一/下一周期，按本地自然日历、周一至周日划分范围，导航保留参考日并在目标月份截齐。新版直接按原始时段的可靠开始日期和 seconds 统计；总计包含日期未知的时长，阅读天数不包含未知日期，搜索和显示名分组不缩小全库统计。浏览器五视口和 ARMv7 升级验证跨年周、闰日、只读返回与三份系统 ZIP；自动测试另覆盖夏令时。只验收总时长与阅读天数，未包含上游图表、排名、读完/在读数。见[阅读统计周期概览验收](VALIDATION.md#阅读统计周期概览)。

本书阅读记录对照固定 MD3 的 `BookInfoScreen` 详情菜单、`BookInfoViewModel.observeReadRecordIfNeeded`、`ReadRecordRepository.getBookCopySessions`、`getBookCopyReadTime`、`getBookCopyTimelineDays` 和 `BookReadRecordSheet`。新版以书架副本标识归属时段，不按书名或旧地址推断未归属记录；展示本地开始日期、可靠开始时间、累计秒数及章节快照。上游时段行使用结束时间，新版没有对应可靠字段，不从前台时长推算。浏览器五种视口和 ARMv7 升级验证同名副本、未知日期、空记录、滚动返回及新版 ZIP 恢复；与全库聚合列表及全库统计概览分别验收。见[本书阅读记录验收](VALIDATION.md#本书阅读记录)。

阅读记录多选对照固定 MD3 的 `ReadRecordScreen`、`LatestReadItem`、`deleteSelectedReadRecords` 和 `ReadRecordRepository.deleteReadRecord`：长按进入、点击切换、选中数量、返回退出及确认删除。固定官方 `ReadRecordActivity.sureDelAlert` 用作单组删除对照。新版在现有简洁和增强聚合列表提供多选入口，当前结果全选与反选保留隐藏选中项并提示数量。按新版显示组身份在一个事务中删除，包含提交时仍属所选组的新增时段，保留移出组的时段；原书库及其他集合保持。浏览器五种视口与 ARMv7 的触摸选择、取消、实际删除、重启和新版 ZIP 恢复通过。此项不包含 MD3 的日期明细、时间线或完整图表。见[阅读记录多选删除验收](VALIDATION.md#阅读记录多选删除)。

单书阅读记录开关对照固定 MD3 的 `BookInfoScreen.BookInfoOverflowAction`、`BookInfoViewModel.toggleReadRecordDisabled` 和 `ReadRecordRepository.saveReadSession`：仅对入架书提供选项，按当前副本保存，全局关闭优先。固定官方 `ReadRecordActivity` 在此项用作全局开关对照。新版用书库中的副本标识区分同书名、同作者的书；采用正向标签“记录本书阅读时长”，未设置时默认开启。单书关闭不影响进度、书签和历史。浏览器与 ARMv7 均验证同名副本独立、全局覆盖、重新开启只计新时间和新版 ZIP 恢复。未入架搜索预览在浏览器验证；音频、视频及本版 ARM64/iOS 交互不在已验范围。见[单书阅读记录开关验收](VALIDATION.md#单书阅读记录开关)。

分组更新以官方 `BookGroup.onlyUpdateRead`、`GroupEditDialog`、`BaseBookshelfFragment`、`BooksFragment`、`MainViewModel.addToWaitUp` 和 `filterBooksForTocUpdate` 为准。菜单和下拉更新处理当前分组的书；`enableRefresh` 单独控制下拉。原版以 `max(simulatedTotalChapterNum() - durChapterIndex - 1, 0)` 判断未读数。模拟追更采用 Java `Period.between` 的日分量，跨整月不能直接按总天数计算。原版全库后台入口 `upAllBookToc` 使用单独的全局设置；本版书架菜单不启动后台任务。固定 MD3 的分组实体含 `isPrivate`，没有官方的 `onlyUpdateRead`；导入缺字段时默认为关闭。浏览器采用触摸阈值识别下拉，不等同于 Android 原生刷新动画。

分组排序对照官方 `BookGroup.getRealBookSort`、`GroupEditDialog.sp_sort`、`BooksFragment` 和 MD3 `BookshelfManageScreenConfig`。原值 `-1` 继承全局，`0～5` 对应最近阅读、更新时间、书名、手动、综合和作者。过滤后的手动移动参照 `mergeFilteredOrder` 与 `BookshelfManageViewModel.updateBookOrder`，只替换可见书在全局顺序中的位置，使用最新记录并在单一事务中保存。界面采用手柄而非移植原版 Android 拖动组件，边缘自动滚动和完整文件夹布局仍未等价；中文排序继续使用浏览器 localeCompare，不能视为 Android 中文比较器的完全等价实现。分组的未知字段和 64 位掩码随备份保留，原版兼容文件限 64 个自定义分组；本版平台验收见 [验证记录](VALIDATION.md)。

`26112801` 在 ARMv7 模拟器上验证了这套规则：Alpha 设为「默认」后跟随全局作者排序，Beta 的触屏手动顺序跨应用重启和系统 ZIP 恢复保留。恢复后再导出的原版书架、分组、书签及配置文件与首次导出逐字节一致。原版 SQLite 的分组转换有自动化测试，原生 SQLite 恢复和 ARM64/iOS 交互仍待验收。

`26112802` 的 ARMv7 验收使用系统导入的七本公开书，按真实请求核对分组菜单、受限更新和真实下拉；关闭下拉不影响菜单。旧版阅读位置在载入目录后保留，系统 ZIP 恢复并再导出的书架、分组、书签及配置逐字节一致。模拟追更日期分量另外通过真实 Java `Period` 的 150 组日期验证。ARM64/iOS 交互和原生 SQLite 恢复待验收。

## 界面基准

26112918 对照固定官方 `ReadRecordActivity` 的长按入口、`ReadRecordEditDialog` 的预填与非空书名校验，以及 `ReadRecordDao.renameBook` 按当前显示书名和作者更新分组的行为。固定 MD3 的长按进入多选。新版在两种布局提供独立编辑按钮，保存时重新读取时段分组，仅写入新版显示信息；保留真实书名、作者和时长。同名同作者合并展示，未改动的未知作者仍保留各自身份。见[验收记录](VALIDATION.md#编辑阅读记录显示信息)。

26112917 对照固定官方 `ReadRecordActivity` 的行点击处理：按书名查找、过滤作者，以 `durChapterTime` 选择最近副本；无匹配则把书名交给 `SearchActivity`，有匹配则调用 `Context.startActivityForBook` 按书籍类型选阅读器。固定 MD3 的总览和非多选列表也向 `onBookClick` 传书名与作者。新版按自身书库的最近阅读时间选择；作者未知或最晚时间并列时不猜测，只预填搜索。本次核实 TXT、文字 EPUB 和已缓存在线正文，不包含专用音频、视频或漫画阅读器。见[验收记录](VALIDATION.md#阅读记录打开书籍)。

26112916 对照固定官方 ReadRecordActivity 的两种行删除入口和 sureDelAlert：确认展示书名、作者，ReadRecordDao.deleteByBook 在确认时删除对应分组。新版复用自身的列表身份解析，并在同一事务中读取书籍和时段，删除确认时仍匹配的记录。固定 MD3 另有记录、明细和时段删除，本版只验收新版单书汇总删除，不表示这些细分操作已完成。见[验收记录](VALIDATION.md#删除单本阅读记录)。

26112915 对照固定官方 `book_read_record.xml/menu_fixed_card` 和 `AppConfig.readRecordFixedCard`，默认固定。官方 `ReadRecordActivity.initView` 仅在增强布局且取消固定时，将卡片移入列表作为首项；简洁总计仍在列表之外。新版采用同一行为，保留独立偏好，搜索与全库总计各自保持作用范围。固定 MD3 的 `SummarySection` 另有日期总览和全库统计，本版不包含这些筛选及图表。见[验收记录](VALIDATION.md#固定阅读统计卡片)。

26112914 的时长显示对照固定官方 `ReadRecordActivity.formatDuring`、`menu_use_days`、`menu_show_seconds` 和 `AppConfig` 的两个默认值。固定 MD3 的 `ReadRecordTimeFormatter.formatReadDuration` 按天、时、分、秒拆分时长；该函数本身没有这两个菜单选项。新版在汇总后的秒数上格式化，独立保存选择，不改时段或排序值。详见[验证记录](VALIDATION.md#阅读时长显示)。

26112913 的全局阅读记录开关对照固定官方 `book_read_record.xml/menu_enable_record`、`ReadRecordActivity` 的菜单选中态和 `ReadBook.upReadTime` 的停用判断；官方 `AppConfig.enableReadRecord` 缺省开启。固定 MD3 在 `ReadRecordActionsSheet` 显示状态，`ReadRecordRepository.saveReadSession` 先检查全局开关，再处理单书规则。新版用独立布尔偏好控制时段写入，不影响位置保存；本次只验收全局开关。浏览器与 ARMv7 的前后台计时、数据保持和新版备份结果见[验证记录](VALIDATION.md#全局阅读记录开关)。

26112912 新增全部阅读记录清除：确认提示覆盖搜索未显示及确认前新增的记录，取消保持搜索和数据，单事务清除、防重复提交，失败可重试。610 项测试通过（含真实 JVM），1 项可选输入跳过，12 项新增回归、32 项相关测试及生产构建通过。三尺寸浏览器验证取消、无匹配时清除、确认期间新增记录、空库、重载、重新阅读和新版 ZIP 恢复。ARMv7 从 26112911 升级，搜索后取消不改变数据，无匹配时确认清除全部 17 段，重启后零记录且排序/布局保持；系统导出仅创建时间和 records 变化。实际阅读产生 1 段 43 秒的新记录，再次清除后通过系统 ZIP 恢复，再导出的完整新版载荷与清除前相比仅创建时间不同，恢复 17 段共 450 秒。本版 ARM64/iOS 实际交互未验收。 对照固定官方 ReadRecordActivity.clearRecords/ReadRecordDao.clear 及 MD3 ReadRecordRepository.clearReadRecords；采用新版 records 单事务，不引入旧表或旧格式映射。

26112911 新增阅读记录本地搜索：按展示书名或作者做忽略大小写和首尾空白的字面筛选，保留三种排序、原始时段和完整摘要。598 项测试通过（含真实 JVM），1 项可选输入跳过，9 项新增回归及生产构建通过。三尺寸浏览器验证搜索、清除、无结果、滚动后的搜索栏、排序和布局切换、重载及新版 ZIP 恢复；搜索栏与排序菜单的层级修正后，三尺寸菜单各项均可点击。ARMv7 从 26112910 升级，大小写、空白、作者、同名作者、特殊符号、无结果、底部搜索及排序/布局联动通过。仅搜索后系统 ZIP 与升级前相比只创建时间变化；17 段记录合计 450 秒及其他集合保持。进程重启清空搜索并保留书名排序/简洁布局；实际改为时长排序/增强布局后，通过系统 ZIP 恢复，再导出的完整新版载荷仅创建时间不同。本版 ARM64/iOS 实际交互未验收。 官方 ReadRecordActivity.initSearchView/initData 与 ReadRecordDao.search 将搜索用于书名和作者列表，同时保留全部记录摘要；MD3 ReadRecordViewModel 同样将搜索和总时长分开。新版选择字面子串搜索，不复制 SQL 通配符，也不引入数据字段或旧格式映射。

26112910 新增阅读记录按书名、累计阅读时长及最近阅读排序，保留同名不同作者、原始时段和其他数据。589 项测试通过（含真实 JVM），1 项可选输入跳过，7 项新增回归及生产构建通过。三尺寸浏览器验证三种排序、单选标记、滚动后的菜单、增强布局、重载及新版 ZIP 恢复。ARMv7 从 26112909 升级，三种排序、同名作者区分、滚动后菜单、布局切换和进程重启通过；系统 ZIP 读回只改变排序、布局两个设置和创建时间，17 段记录合计 450 秒及其他集合保持。实际改为另一种排序和布局后恢复，重新系统导出的完整新版载荷仅创建时间不同。本版 ARM64/iOS 实际交互未验收。 对照固定官方 ReadRecordActivity.onCompatOptionsItemSelected/initData、book_read_record.xml 和 ReadRecordDao.allShow；新版按显示书名/作者汇总，排序使用独立字符串偏好。缺省沿用新版最近阅读顺序，中文比较使用 Intl.Collator，不映射原版整数设置。固定 MD3 ReadRecordOverviewViewModel 的时间范围/图表属于未完成的独立范围。整组核对见 [审查记录](audit/REVIEW-20261129.md)。

26112909 新增为未分组订阅源添加分组：输入名称后确认，把最新未分组成员加入新组或已有组，包含停用源；保留已有分组源、顺序、收藏和历史，不创建独立空组。582 项测试通过（含真实 JVM），1 项可选输入跳过，13 项新增回归及生产构建通过。三尺寸浏览器验证空名称、取消、已有组、确认期间成员变化、无成员不写、新组不自动选择、主页空状态、重载及新版 ZIP 恢复。ARMv7 从 26112908 升级，空名称禁用、已有组提示、取消保留选择、三个源加入 Added、无成员不创建空组、未分组主页空状态和进程重启通过。系统 ZIP 读回仅 D/F/G 的 groups 与创建时间变化，其他字段和集合保持；恢复操作前备份再导出后，完整新版载荷仅创建时间不同，缺失与空数组分组均正确恢复。本版 ARM64/iOS 实际交互未验收。 对照固定官方 GroupManageDialog.addGroup、RssSourceViewModel.addGroup 及 RssSourceDao.noGroup；采用新版 groups 缺失或空数组的未分组定义，不读取旧字段。

26112908 新增订阅分组多选移除：选择现有精确组名，确认时处理最新全部成员，重叠成员只更新一次，保留源、顺序、其他分组、收藏和历史。569 项测试通过（含真实 JVM），1 项可选输入跳过，12 项新增回归及生产构建通过。三尺寸浏览器验证选择/取消、消失组、新加入成员、成员去重、主页筛选回退、重载和新版 ZIP 恢复。ARMv7 从 26112907 升级，空选禁用、全选/清除、取消保留选择、确认移除两组并更新四个源、停用成员保留、主页筛选回退和进程重启通过。系统 ZIP 读回确认仅四个源的 groups 与创建时间变化，其余源字段、顺序、收藏、历史和其他数据保持；恢复操作前备份再导出后，完整新版载荷仅创建时间不同。本版 ARM64/iOS 实际交互未验收。 参考固定官方 RssSourceViewModel.upGroup/delGroup 及 MD3 GroupManageBottomSheet、RssRepository.deleteGroups；采用新版精确组名和单事务成员更新，不映射旧字段。 官方 GroupManageDialog.addGroup 调用 RssSourceViewModel.addGroup，后者把 RssSourceDao.noGroup 返回的未分组源分配到输入组名；后续待迁移范围据此记为“为未分组源添加分组”，不新增独立空组实体。

26112907 新增订阅源所选确认删除，捕获稳定 ID 与原搜索/筛选范围，单事务重查最新记录；失效项跳过，新匹配项不自动加入，保留未选源及文章收藏和阅读历史。557 项测试通过（含真实 JVM），1 项可选输入跳过，10 项新增回归与生产构建通过。三个视口的批量页和确认框无横向溢出；取消、确认期间改名与新增匹配、范围删除、重载和新版 ZIP 恢复通过。ARMv7 升级、空选禁用、同名/停用源的搜索和筛选、取消保留选择、确认删除四项、进程重启、收藏/历史正文阅读与系统 ZIP 恢复通过。本版 ARM64/iOS 实际交互未验收。 对照固定官方 RssSourceActivity.delSourceDialog/RssSourceViewModel.del 和 MD3 RssSourceScreen.onDeleteSelected，使用新版稳定 ID 与存储事务。

26112906 本地订阅源搜索对照固定官方 RssSourceActivity.upSourceFlow/RssSourceDao.flowSearch，以及 MD3 RssSourceViewModel.filterData/RssSourceScreen。新版以自身 name、url、groups 做不区分大小写的字面匹配，并与精确组/启停范围相交。旧规则对象中的名称、分组和注释不参与搜索。搜索条件与稳定 ID 一起捕获，确认、导出和分享时重新检查；不提供远程文章搜索。547 项测试、生产构建和三尺寸浏览器通过，ARMv7 升级、名称/地址/分组搜索、筛选与选择清理、系统 JSON 读回、分享选择器打开/取消、批量取消/确认、重启和系统 ZIP 往返通过。本版 ARM64/iOS 交互未验收。

26112905 所选订阅源导出、分享与导入参考固定官方 RssSourceViewModel.saveToFile、RssSourceActivity 与 MD3 对应管理入口。新版使用自身版本化文档和稳定 ID；按当前范围重读最新字段，保留所有新版扩展，不映射成旧字段。导入默认保留已有记录，明确覆盖使用单一事务完整替换；535 项测试、生产构建和三尺寸浏览器验证通过；ARMv7 升级、系统 JSON 保存内容读回、分享选择器打开/取消、导入默认跳过及删除/改名后的明确覆盖、重启和系统 ZIP 往返通过。测试环境无分享接收应用，未发送；浏览器分享与文件选择采用替身。本版 ARM64/iOS 交互未验收。

26112904 订阅源区间选择对照固定官方 RssSourceAdapter.checkSelectedInterval 与 RssSourceActivity 菜单，以及固定 MD3 RssSourceViewModel.checkSelectedInterval 和 RssSourceScreen。两者均按当前列表中首尾已选项的闭区间补选；新版以稳定 ID 和当前筛选、排序后的列表执行，不引入数据字段或旧格式映射。520 项测试通过（含真实 JVM），1 项可选输入跳过，生产构建通过。7 项新增回归覆盖空选/单选、反向端点、同名/停用源、筛选、删改及新加入项、重排、取消和确认批量操作，以及新版完整 ZIP 往返。390×844、834×1194、1194×834 浏览器列表无横向溢出；单选、反向区间、切组清空、筛选后补选、取消和确认、重新加载及应用归档恢复通过。ARMv7 已验证升级、空选/单选、跨滚动反向端点、同名和停用源、筛选排除隐藏项、取消和确认批量置顶、重启及系统 ZIP 往返。实际再改变顺序后恢复，重新导出的完整新版载荷仅创建时间不同。本版 ARM64/iOS 交互未验收。

26112903 订阅源置顶/置底参考固定官方 RssSourceViewModel.topSource/bottomSource、RssSourceActivity 的所选菜单及 MD3 RssRepository.topSources/bottomSources。两个上游置顶时连续减小排序数值会反转所选块；新版保留当前块内顺序，将整块移到全局头尾，确认框说明筛选与全局顺序的关系。采用自身 order 字段与单一事务，实际位置未变时不写；最新分组/启停/规则及其他字段保留。513 项测试通过（含真实 JVM），1 项可选输入跳过，生产构建通过。390×844、834×1194、1194×834 浏览器验证管理页、批量页和确认框无溢出，置顶、筛选置底、取消保留选择、相对顺序、重新加载及新版 ZIP 恢复通过。ARMv7 升级、单项/批量操作、取消、停用源、筛选全局移动、重启和系统 ZIP 往返通过；实际再次移动后恢复，再导出的新版完整载荷仅创建时间不同。原版格式不在范围内，本版 ARM64/iOS 交互未验收。

订阅全局分组管理参考固定官方 GroupManageDialog、RssSourceViewModel.upGroup 和 renameGroupExact，以及 MD3 RssSourceScreen、RssSourceViewModel 和 RssRepository。新版直接操作自身 groups 数组，精确匹配并保留其他组顺序，重命名到已有组合并去重；同名操作不写数据。确认按提交时最新的所有成员执行，包含停用源，并使用单一事务。497 项测试、生产构建、三尺寸浏览器及 ARMv7 升级、空名称、同名不变、合并说明和取消/确认、筛选回退、重启与系统 ZIP 恢复通过。实际再次移组后恢复自己的 ZIP，再次导出的新版完整载荷仅创建时间不同；本版 ARM64/iOS 交互未验收。原版存储格式不在范围内。

订阅源批量操作对照固定官方 RssSourceAdapter 的当前列表全选/反选、RssSourceActivity 的选择确认与 RssSourceViewModel 的启停和增减分组，以及 MD3 RssSourceScreen 的稳定 ID 选择。新版切换筛选范围清空选择；确认捕获 ID 和范围，单个事务内读取最新数据并只修改对应管理字段。不存在或已移出范围的源跳过；不会修改原规则字段。483 项测试、生产构建、三尺寸浏览器及 ARMv7 升级、选择范围、取消、重复分组、精确移除、单独启停和重启通过。系统恢复自己的 ZIP 后再次导出的新版完整数据仅创建时间不同，未选源和其他数据保持。官方 rss_source_sel.xml 仅标记已验收的启停及增减分组四项；MD3 管理页只标对应功能，不能视为整页完成。全局组重命名和单组移除在 26112902 另行验收，规则源远程文章搜索仍未迁移，本版 ARM64/iOS 交互未验收。

26112810 的订阅源管理参考固定官方的 RssFragment、RssSourceViewModel 及 MD3 的 RssScreen、RssViewModel 和源管理页。两个上游都提供按组展示启用源和管理入口；新版在 Feed 自身保存启用状态和分组，使用管理页编辑单项。更新规则保留新版启停与分组，编辑名称或分组不改写规则对象。471 项测试和生产构建通过；三尺寸浏览器与 ARMv7 已验证单源管理和主页筛选。ARMv7 还验证了进程重启和系统 ZIP 恢复，重新导出的新版载荷仅创建时间不同。批量启停在 26112901、全局组重命名/单组移除在 26112902 另行验收；远程规则搜索仍未实现。详见[验证记录](VALIDATION.md)。

订阅文章分享对照官方 ReadRssActivity 的 menu_share_it 与固定 MD3 RssReadRouteScreen。两者优先分享当前 WebView 地址，再回退到文章链接。新版阅读 RSS 纯文本快照，没有内嵌网页导航，因此直接使用文章地址，复用系统文本分享。收藏和历史不需要更改数据结构。浏览器无系统分享时提供链接预览、复制与手动选择。

`26112809` 通过 461 项测试、生产构建和三尺寸浏览器验证。ARMv7 原地升级后，普通文章、收藏及历史均打开系统分享面板并取消；无链接文章分享禁用，停止样本服务后可从保存正文打开收藏和历史。分享前后系统 ZIP 的新版载荷仅创建时间不同。面板未显示完整 URL，精确文本由参数测试及浏览器预览核对，未选择接收端。浏览器分享取消与剪贴板使用替身，本版 ARM64/iOS 实际交互仍未验收；详见 [验证记录](VALIDATION.md)。

订阅历史参考官方 ReadRss、RssReadRecordActivity、rss_read_record.xml 和默认开启的 enableRssReadRecord；MD3 RssReadRecordRepository 用于功能对照。新版按来源与文章地址区分，主动重读更新正文和最近时间；不复制原版仅按地址且重复插入忽略的存储语义。主页查看全局历史，文章列表和阅读页查看本来源，可切换来源、重开正文、关闭记录和确认清空。历史与收藏独立，采用新版自己的备份数据；未新增原版 RssReadRecord 导入导出。449 项测试、生产构建和三尺寸浏览器通过；ARMv7 原地升级、实际历史开关/重读/范围清空、真实断网重启、系统 ZIP 恢复和再次导出通过。新版历史、独立收藏和公开书库保持。最终 ARMv7 构建进一步核对历史与改名收藏各自的标题和正文，确认从历史转存的收藏不会带出阅读时间；本版 ARM64/iOS 交互未验收，详见验证记录。

订阅收藏对照官方 `ReadRssViewModel`、`RssFavoritesActivity/Fragment/Dialog`、`rss_read.xml`、`rss_favorites.xml`，MD3 `RssFavoriteRepository` 作参考。点击星标先保存，再编辑标题和分组；来源与文章地址共同标识，列表按分组查看，单条/分组/全部删除确认。新版保存可独立离线阅读的正文快照，重复收藏保留已存内容，使用自己的本地数据表及独立备份项。没有增加原版收藏表导入或导出。433 项测试、三尺寸浏览器及 ARMv7 升级、分组编辑、删除确认、真实断网重启和系统 ZIP 恢复通过；新版收藏和公开书库数据保持。本版 ARM64/iOS 交互未验收，详见验证记录。

主导航参考官方 `pref_config_other.xml` 和 `MainActivity.upBottomMenu/upHomePage`。发现和订阅均默认显示，隐藏入口后按实际页面重新排列；未显示的启动目的地回退到书架。MD3 另有首页和自定义顺序，本版采用经典四入口。新版使用自己的界面偏好，入口显隐不删除书库或订阅数据。

`26112806` 的四种入口组合通过三尺寸浏览器和 ARMv7 操作验收。隐藏的启动页回退、重新显示后的原选择、订阅启动及新版系统 ZIP 恢复保持均已核对；公开书库、书源、订阅和阅读记录未改动。ARM64/iOS 本版交互未验收。

阅读记录布局对照官方 ReadRecordActivity、item_read_record.xml、item_read_record_enhanced.xml、view_read_record_summary.xml 和 readRecordSimpleLayout（默认 true），MD3 ReadRecordScreen 作对照。官方按书名/作者聚合时长，书架关联取最近阅读版本；封面依次用当前书架、保存的 coverUrl、日夜记录默认图、白色占位，受 WiFi 限制。Tauri 保留原始时段并仅在展示时汇总，保持现有最近阅读排序；旧未知作者不按同名书猜测。移除书籍前保留对应记录的作者和封面，记录不随书籍删除。

官方 mergeRestoredReadRecord 对本地时长取最大值；因此兼容导出先按设备/书名/作者合计全部时段，避免逐段恢复只剩最大一段。Tauri 备份不聚合、不改秒数。原版 readRecordCovers 归档转换为本地图片，SQLite/ZIP 身份归一并兼容已生成的旧 ID。显示元数据仅保留和读取，未知作者追认、原版合并/修复及全部统计图表尚未迁移。封面后台下载落盘与 Glide 缓存也不完全等价。平台状态见[验证记录](VALIDATION.md)。


封面「仅 WiFi」对照官方 `pref_config_cover.xml/loadCoverOnlyWifi`、`OkHttpStreamFetcher` 及 `Context.isWifiConnect`。默认 false，实际请求前检查 WiFi。搜索、发现和阅读记录把该设置传给加载器；书架适配器及 `BookInfoActivity.showCover` 的前景/模糊背景均明确传 false。MD3 的详情也使用该设置，本版选择官方范围；原版搜索局部封面更新传 false 的特例未复刻。26112805 已接入阅读记录封面和回退。

Tauri 在结果列表采用系统连接查询、下载前复核及独立图片缓存，支持前台/网络变化和原版备份配置。浏览器只有明确的连接类型才能放行受限请求，无法识别时阻止新网络封面。关闭开关以及书架/详情继续原加载路径。本地 data 封面始终可用；原生独立缓存的容量、加载格式、认证和书源脚本请求仍与 Glide 不等价。验证与限制见 [验证记录](VALIDATION.md)。

`26112804` 的三尺寸浏览器通过颜色像素和请求日志核对限制及详情例外，网络类型由受控替身提供。ARMv7 实际切换系统 WiFi，验证缓存跨搜索重开、新图阻止、详情例外和重连后当前列表自动加载；开关跨进程重启和系统 ZIP 恢复保留。原书、正文、书签、进度、分组及书源保持，九个原版兼容文件在恢复再导出后逐字节相同；搜索历史导出时间重新生成。真实蜂窝网络、换源专用入口、ARM64/iOS 交互未验收。

详情分享对照官方 `BookInfoActivity.menu_share_it`、`SourceCallBack.callBackBtn`、`StringExtensions.isTrue`、`Book` 及 MD3 `BookInfoViewModel` 的 Share 分支。两者默认文本均为书籍地址加 `#` 和 Gson JSON，官方不限制本地书。Tauri 仅投影固定提交的持久化 Book 字段及已知 ReadConfig，保留精确分组整数、原始位置和自定义封面/简介；未知字段留在备份中，不进入分享。没有原文件路径的本地书使用空地址，不宣称可在接收端直接打开文件。

回调的 `null` 在 trim 前比较，`0.0` 的正则点号是通配符；实现保留这两个原版细节。回调拿到分享前捕获的文本，只有返回假值才继续，抛错不回退。支持书源变量和明确的复制动作；其他 UI 扩展、Rhino Java 对象方法及回调长整数精度仍存在差异。Android 系统面板、iPad 弹出锚点和浏览器预览使用现有平台桥；本版实际平台验收结果见 [验证记录](VALIDATION.md)。

`26112803` 在 ARMv7 上通过系统 ZIP 恢复样本，实测网络书、本地书和未入架预览的分享面板打开与返回取消；回调拦截和抛错均未继续分享。没有选择接收目标。系统 ZIP 读回确认全部书籍字段、原正文、书签、高亮、位置、书源、分组和未知元数据未变。三种尺寸浏览器核对了文本回退与主动复制，浏览器系统分享和剪贴板使用替身；ARM64/iOS 交互仍待验收。

Legado `activity_main.xml` 使用 50dp 无标签底栏。实际默认主题由 `ThemeConfig.applyTheme` 设置为棕色 `#795548`、红色 `#e53935`、灰底 `#f5f5f5`，并非仅查看 `colors.xml` 得到的蓝色。本轮已按实际默认主题、原始图标／欢迎页资源和独立页面结构迁移。原版欢迎页没有独立 Lottie/逐帧动画，默认 500ms，进出依赖平台窗口过渡。iOS 静态 LaunchScreen 与进入后的欢迎页过渡分开实现。

完整入口清单和明确未迁移项见 [全面迁移审查](audit/COVERAGE.md)。当前尚未完成所有页面和交互的一比一迁移。

目录「使用替换」对照官方 `TocActivity`、`ChapterListAdapter.upDisplayTitles`、`BookChapter.getDisplayTitle`、`ReplaceRuleDao.findEnabledByTitleScope`，以及 MD3 `TocViewModel`。全局偏好默认关闭；单书的显式选择优先，未指定时 EPUB 和图片类不启用，其余继承默认值。普通行与扁平分卷标题先去 CR/LF，按偏好转换简繁，再按范围和顺序逐条应用标题规则；替换产生空白时保留上一步，脚本可读取原章节索引。搜索依据官方 `TocListState.searchIndexes` 匹配原名，底栏保留原当前章名。浏览器正则及 OpenCC 词表与所有 Android 行为不保证一致，不支持原版全部脚本接口或超时后自动禁用规则。338 项公开测试和三尺寸浏览器通过；ARMv7 系统导入验证卷章替换、原名搜索、脚本索引、空白回退、单书与 EPUB 默认选择及重启记忆。系统 ZIP 读回保留 10 条原章节、位置、书签和六条规则，手动关闭后再恢复为开启。本版 ARM64/iOS 交互及原生 SQLite 恢复仍未验收。详见 [验证记录](VALIDATION.md)。

章节字数取自官方 `BookChapter.wordCount`、`AppConfig.tocCountWords`、`TocActivity.menu_load_word_count` 和 `ChapterListAdapter`。开关全局保存且默认开启，卷标题隐藏字数，普通行显示非空原值。`BookChapterList` 按 `AppPattern.wordCountRegex` 从章节信息识别字数；`BookHelp` 在启用时为新保存的在线文字正文计数。`StringUtils.wordCountFormat` 用 UTF-16 长度，严格大于 10000 才使用 `DecimalFormat("#.#")`。MD3 的 `TocViewModel`、`TocMenuActions` 也使用全局设置；其状态图标依据下载状态切换，本版按官方独立显示已有字数。新导入 EPUB 不自动生成全部字数，不将书籍总字数当作章节字数。ARMv7 模拟器验证了跨书开关、进程重启后保留设置、保存新正文时按开关计数，以及从系统导出的 ZIP 恢复关闭状态。TXT、SQLite 转换和格式阈值由自动化测试覆盖；本版 ARM64/iOS 交互尚未验证。详见 [验证记录](VALIDATION.md)。

长目录定位对照官方 `fragment_chapter_list.xml`、`ChapterListFragment` 和 `TocListState`。底栏首尾控制实际显示的列表，当前章按钮先在普通目录展开所属卷，搜索中依次回退到命中章、可见卷；查询变化从首行开始，回到普通目录时定位当前章或所属卷。MD3 `TocScreen` 使用浮动菜单和动画，本版采用官方底栏与上下箭头。定位不进入正文，多级 EPUB/PDF 导航不在本次实现范围。`26112709` 的 316 项公开测试、三尺寸浏览器实际可见边界及 ARMv7 模拟器验收通过：系统导入 181 行目录，验证当前行、首尾、倒序、搜索回退和折叠后定位；系统导出读回确认目录、正文、书签、进度及原有展开偏好保持。四阶段构建成功；ARM64/iOS 本版交互未验收，详见 [验证记录](VALIDATION.md)。

目录对照官方 `Book.ReadConfig.tocExpanded`（默认开启）、`TocActivity` 和 `TocListState`：按书保存默认展开状态，折叠时显示当前章所在卷；搜索遍历完整目录并显示匹配章节的祖先，退出搜索恢复手动折叠。MD3 的 `TocHierarchy` 和 `TocViewModel` 也区分普通和搜索列表；本版采用官方只包含相关卷的结果。现有扁平分卷支持卷内倒序，未实现多级 EPUB 导航树或 PDF 大纲。原版书架 ZIP、SQLite 转换和 Tauri ZIP 均处理单书偏好。`26112708` 的 ARMv7 模拟器已验证折叠卷搜索和清除、按书持久化及系统 ZIP 导出再恢复；ARM64/iOS 交互未验收，详见 [验证记录](VALIDATION.md)。

书签以官方 `Bookmark`、`BookmarkDao`、`BookmarkDialog`、`AllBookmarkViewModel` 及 `TocViewModel` 为基准。单书和全局均可导出原版八字段 JSON 及带章名、原文、摘要的 Markdown。全局 Markdown 在书名或作者任一项变化时生成新标题，避免不同书籍因共用作者或书名而连在一起。字符位置按 UTF-16、标题和段首缩进换算；Tauri 旧书签仅保存的比例位置无法反推出原始字符。

官方 `AllBookmarkActivity.onItemClick` 按书名及作者查询书架，未找到时打开 `BookmarkDialog`；`BookmarkDao.flowAll` 不连接书架表，`BookshelfManageViewModel.deleteBook` 不删除书签。`26112704` 据此保留移出书架后的书签，全局页可编辑、删除和导出。恢复或加入同名同作者书籍时再关联；全局操作按书名、作者和创建时间处理同一记录，合并 Tauri 多版本书籍造成的重复副本。MD3 的搜索及按书分组采用固定提交中的 `AllBookmarkViewModel` 作对照，保留官方列表外观；未迁移 MD3 全部批注面板。

下拉书签对照官方 `ReadView.onTouchEvent`、`ReadBookActivity.toggleBookmark` 和 `MoreConfigDialog`：默认关闭，分页或滚动章首允许下拉；最终松手位置须仍达到阈值且纵向占优。没有可见正文时不添加书签；有正文但尚无书签时直接添加，同页有多条时先确认。MD3 的 `PullBookmarkGesture` 同样拒绝在已交给翻页的手势中重新抢占指针；其 `ReadBookmarkDelegate` 在有多条时只删最近一条，本版采用官方的确认方式。Tauri 以当前 WebView 排版的可见 UTF-16 范围查询精确书签，旧比例位置不参与自动移除。浏览器/iOS 的默认触摸容差和页标记绘制不是 Android 原生视图。

`26112707` 在 ARMv7 模拟器通过系统 ZIP 恢复、默认关闭及自定义阈值、同页多条取消与确认、单条新增移除、后页角标与跨章返回、滚动章中不触发和章首切换验收。系统导出读回核对公开正文、另一章书签、页首字符位置及设置。297 项公开测试、三尺寸浏览器及移动端构建通过；本版 ARM64/iOS 交互及原生选文手柄等边界未验收，详见 [验证记录](VALIDATION.md)。

正文搜索对照官方 `ui/book/read/ContentSearch.kt` 及 `ui/book/searchContent/ContentSearchScope.kt`、`SearchContentViewModel.kt`、`SearchContentAdapter.kt`，另检查 MD3 的 `SearchContentRepository.kt`。官方字面匹配使用 UTF-16 坐标、区分大小写、非重叠匹配；向上从当前起点按章及命中位置倒序，向下正序，均包含起点。官方方向锚点用标题／正文分区指纹和邻文拒绝歧义定位。

`26112705` 的结果列出每次命中，使用实际显示的净化、简繁和分段结果，点击后重新校验字符锚点，滚动或翻页至目标并临时标出匹配词。正文指纹独立于标题长度；变化后只接受唯一邻文，无法确定时提示重搜。现有书签与手动高亮不被搜索改写。范围保存并随设置备份；仅搜索已缓存非分卷章节，逐章停止，上限 1,000 条。阅读菜单起点取当前可见字符，选文入口取选区起点。

`26112706` 依据官方 `AppConfig.contentSearchReplace`、`SearchContentViewModel.replaceEnabled` 及 `ContentProcessor.getContent` 新增搜索独立替换开关，默认关闭；只有搜索和本书同时启用时才应用有效标题／正文规则，不改本书的阅读开关。切换立即重搜并隔离旧响应。简繁、去重标题与重新分段仍使用阅读处理流程。MD3 的 `SearchContentRepository` 将替换开关列入会话有效性，当前实现采用对应的结果失效处理；历史和完整会话未迁移。

方向搜索捕获显示正文的起点锚点，转换到本次搜索正文后再比较命中位置；无法唯一对应时提示调整替换选项或全局搜索。全局搜索原文里的词如果已在阅读页被替换，也不能跳转，结果保留并提示重搜。正文变化后还要求邻文在原文本中唯一，防止删除一个重复段落后误跳到仅存副本。正文搜索范围及替换选择可从原版 `config.xml` 导入，并随 Tauri 设置备份；排除设置或忽略阅读配置时保留当前值。未宣称 Tauri 重新导出的原版配置 XML 已完整同步。

`26112706` 的 287 项公开测试、三尺寸浏览器检查和移动端构建通过。ARMv7 原生验证默认原词与开启后的净化词、同章及跨章跳页、本书禁用替换、系统 ZIP 导出读回的独立开关及原始正文、原版配置恢复后的开关和方向范围。ARM64/iOS 交互及原生选文手柄仍待验收，具体边界见 [验证记录](VALIDATION.md)。

Java 正则模式、MD3 搜索历史与完整会话仍未迁移，也不在线获取未缓存正文；隐藏标题不返回标题命中。正文编辑器已有的正则工具不代表阅读页支持正则搜索。

## 采用的分支优点

| 证据 | 采用方式 |
| --- | --- |
| MD3 README 的阅读记录；`data/entities/readRecord`、`ReadRecordRepositoryTest.kt` | 按书籍、章节、日期保存阅读时间轴；后台不累计阅读时长 |
| README 的智能伴生分组 | 由真实阅读状态派生未读、在读、已读，避免维护重复分组状态 |
| README 的书籍备注 | 详情中编辑并随书库备份 |
| `ui/main/MainAdaptiveLayout.kt`、`ListDetailSceneStrategy.kt` | iPad 网格密度、横屏双页、窄窗口回流与安全区；使用窗口宽度而非设备名称判断 |
| README 的手柄翻页 | Gamepad API 与方向键、PageUp/PageDown 阅读翻页 |
| `ReaderEpubFileContractTest.kt`、`reader/semantic` 测试结构 | EPUB 按 spine 顺序导入；保持文本章节；建立本地格式契约测试 |

## 重要兼容边界

两个上游均为成熟 Android 工程，MD3 也不是完成的跨平台工程；其 AGENTS.md 明确记录 Android-first、Rhino/JVM、Room、Android 服务及原生渲染依赖。不能将目录改名或添加 Tauri 壳视作完整移植。

MD3 支持复杂 JavaScript/Java 书源。证据包括 `AnalyzeRule.kt` 的脚本求值和 chapter/book/ruleData 变量优先级，`AnalyzeUrl.kt` 的脚本请求模板，`SharedJsScope.kt` 的共享脚本库，以及 `JsExtensions.kt` 的网络、浏览器登录、验证码、编码/解密 API。首版 Tauri 不支持这些扩展是移植缺口，不是上游的限制。

`legado_app_3.26112401` 已加入独立 QuickJS WASM 虚拟机，执行 `@js:`、`<js>`、jsLib/mainJs、模板表达式和 CSS/JSON/JS 混合规则。Asyncify 桥保持 `java.ajax` 等同步书源语义，支持 HTTP GET/POST、动态请求头、GBK、Base64、MD5、AES/DES、繁简转换和书源/cache/cookie/书籍/章节状态。详情初始化保留对象，目录/正文支持多个下一页地址并去重。登录设置支持静态及脚本生成字段、按钮和 `loginCheckJs`。

Android 的 Tauri 插件通过 Rhino 1.7.15 转换 JVM 类型、处理重载和对象句柄，可使用 Java 标准库中的已开放类、JCA、Jsoup 1.16.2、Hutool 5.8.22、OkHttp 4.12.0。支持 `Packages`、`JavaImporter`、`importClass`，数组保留 Java 类型。网页验证使用独立 WebView，不注入 Tauri 或 JavaScript 原生接口；`startBrowserAwait`、`getVerificationCode` 和 `webView` 接入该窗口。需要交互时等待用户完成验证，回传页面和 Cookie。

iOS 的脚本同样运行于 QuickJS，常用 Java String/Arrays/Base64/Cipher/Jsoup/Hutool API 使用兼容实现；iOS 没有 JVM，任意 Java 库和 Android 类不能直接运行，本版新增独立 WKWebView 验证窗口，尚未做本版 iOS 设备验收。Android 也不具备上游所有 API：复杂网页登录自动判定、webViewGetSource/资源嗅探、依赖 Legado 内部类型或外部 JAR 的规则仍有缺口。漫画及有声书专用阅读器尚未完整移植；WebDAV 已实现，原版全部设置语义与卷曲翻页算法尚未等价。书源可导入不代表网站在线或规则完全兼容。

脚本 CPU 时间与内存有限额；JVM 类访问限制文件、反射/类加载器、进程执行和应用内部类型。规则在独立 VM 执行，页面执行只发生于隔离书源 WebView。原生库调用受 Java 类本身的行为约束，不将此实现称为通用恶意代码沙箱。

本地 EPUB 当前为文字阅读：读取元数据、封面、spine 顺序与章节，正文转为纯文本，去除脚本与嵌入框架。复杂图文排版、DRM、SVG 交互内容不在当前兼容范围。

## 数据与平台

书籍、正文缓存、书源、设置、阅读记录存入 IndexedDB，备份恢复先校验再在单个事务中合并。原生网络由 Rust reqwest 提供以避免网页 CORS；只接受 HTTP(S) GET/POST，限制响应大小与超时。iOS 编译产物、签名安装与实机验证状态分别报告，最新进度见验证记录。

代码以 GPL-3.0-or-later 发布，保留上游 GPL 文本和致谢。此项目与两个上游无官方从属关系。

## 书源管理再审查（3.26112501）

对照原版 `res/menu/book_source.xml`、`book_source_sel.xml`、`ui/book/source/manage/BookSourceActivity.kt`、`ui/login/SourceLoginDialog.kt` 与 MD3 对应入口，补齐以下工作流：

| 上游行为 | Tauri 实现 |
| --- | --- |
| 名称、地址、分组搜索；未分组、启禁用、登录与发现筛选 | 本地筛选，名称、URL、手动、权重、更新、响应时间排序 |
| 多选管理 | 全选当前、反选、启禁用、发现开关、分组加删、置顶底、导出、删除确认 |
| 分组管理 | 精确分组匹配、重命名、移除；显示书架引用和校验状态 |
| 导入与更新 | 本地/URL/JSON 预览、逐项选择、冲突覆盖与用户状态保留、URL 订阅手动更新 |
| 新建和编辑 | 基本/登录/搜索/发现/详情/目录/正文/完整 JSON；未知字段保留，标识变更同步书架引用和登录状态 |
| 校验 | 搜索及详情、目录、正文流程，阶段日志、响应时间、失败筛选，停止后续检查 |
| 书源登录 | 先执行 loginUrl 再生成动态 loginUi，text/password/select/toggle/button/label、默认值、viewName、result、长按标志、回填和刷新、确认 login() |
| 发现分类 | JSON、脚本和标题::地址分类，选择分类请求、刷新、直接登录设置 |
| 网页登录 | Android WebView / iOS WKWebView，后退、刷新、电脑版切换、错误提示、Cookie 回传、预加载脚本和页面提取 |

网页登录依赖系统网络与代理配置。连接错误、服务端响应错误和规则解析错误分别处理；页面能加载不代表第三方书源全部功能可用。

仍需区分的上游能力：二维码导入、二维码分享、完整独立 JS source v2、原版详细规则调试器、资源嗅探、任意 JAR/Android 内部类尚未等价迁移。当前校验日志用于定位失败阶段，不是完整逐行 JS 调试器。停止检查会等待正在执行的请求返回。Android Cookie 清理覆盖书源记录的访问地址及常见根路径 Cookie；登录页的独立 WebView 存储按平台管理。

Cookie 兼容性检查发现 `cookie.getKey(url, key)` 误返回 origin，造成未登录被误判已登录；已依据上游 CookieStore 修正为读取指定 Cookie 值，并补充裸域名、Cookie 合并和清除的回归测试。

发现分类使用的 `infoMap.get/set/put/save/saveNow` 已接入持久状态。Cookie 域键按公共后缀解析匹配原版主域规则，兼容裸域名、子域和 http/https 访问；表单变量、请求客户端和浏览器清理均使用明确的书源上下文。

## 3.26112502 进行中的迁移

新增原始图标、欢迎页、原版默认主题、书源顶栏与行布局、完整字段目录、书架分组及批量管理、净化替换、纯 mainJs 搜索／详情／目录／正文管线。纯 JS 源仍有批量缓存和附加 API 缺口，不称为完整 v2 实现。Android 和 iOS 的 Java 兼容边界不变。

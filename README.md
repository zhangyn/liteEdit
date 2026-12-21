# LiteEdit

类 EditPlus 的轻量 Windows 文本编辑器。Tauri 2(Rust 壳 + 系统 WebView2)+ TypeScript,无前端框架;编辑器内核 CodeMirror 6,语法包按需懒加载。

**安装包 1.7 MB,开箱即用**,无需安装任何运行时(Win10/11 自带 WebView2)。

![截图](docs/screenshot.png)

## 功能特性

- **多标签编辑**:脏标记、**标签只读锁定(Ctrl+Alt+R / 状态栏一键锁)**、关闭/退出确认、会话恢复(含未保存草稿)、Ctrl+Tab 切换
- **打印与导出**:**原生打印 / 导出 PDF**(Ctrl+Shift+P,支持选区/整篇、行号、语法着色与省墨白底配色)
- **语法高亮**:20+ 语言按扩展名动态加载(js/ts/json/html/css/py/c/cpp/java/rs/go/sql/php/yaml/sh/ps1/md…);超 2MB 自动降级纯文本
- **编码**:BOM / UTF-8 / GB18030 / Big5 / UTF-16LE / Latin-1 自动检测;转码保存;以编码重新打开
- **换行符**:LF / CRLF / CR 检测、状态栏切换、保存时规范化
- **查找替换与导航**:正则 / 大小写 / 整词,面板中文化;转到行;**在文件中查找**(Ctrl+Shift+F);**按行筛选(日志)**(Ctrl+Alt+L);**快速模糊打开文件**(Ctrl+P);**正则表达式实时测试器**;**侧栏文档大纲/符号列表**
- **双栏对比与分屏**:**双栏文本对比 (Diff)**(两标签/磁盘/剪贴板并排差异+字符高亮);**编辑器左右分屏**(Ctrl+Alt+\\,双标签对照或同文件同步编辑)
- **代码折叠**:行号旁标记,Ctrl+Shift+[ / ] 折叠/展开
- **自动补对**:`{` `(` `[` 输入自动补右半,引号 `'` `"` 同样;Backspace 删除整对
- **多光标**:Ctrl+Alt+D 逐个加选相同词,Ctrl+Shift+L 一键全选所有相同词,选区拆分为行末多光标
- **二进制与超大日志**:二进制自动检测十六进制只读查看;超过 20MB 大文件支持尾部 2MB 只读日志模式
- **文本与开发工具**:
  - JSON 格式化/压缩/转义反转义/按 Key 排序;SQL 格式化/压缩/**MyBatis 日志一键还原可执行 SQL**;
  - 多行合并为列表(单/双/无引号,静默无打扰)与列表还原;行排序/去重/高亮重复/去行尾空格/Tab↔空格;
  - 命名风格互转(`camelCase`/`PascalCase`/`snake_case`/`kebab-case`/`CONSTANT_CASE`);
  - 表格(CSV/TSV) ↔ Markdown / JSON;**代码高亮导出 HTML / 复制富文本**;**外部命令运行面板**(点击报错行号跳转)
- **编解码与校验**:Unix 时间戳 ↔ 日期时间、Base64、URL、Unicode/中文互转、颜色 HEX ↔ RGB、JWT 解码、MD5 / SHA-256 哈希校验
- **书签与帮助**:Ctrl+F2 / F2 / Shift+F2 书签;**F1 快捷键速查表**;配置 JSON 导出/导入
- **工具栏与布局**:常用操作 + 列表/格式/查重/换行/分屏/窗口置顶/菜单开关;页签顶部/底部可切;菜单栏可隐藏(Ctrl+M);窗口置顶(Ctrl+Alt+P);保存自动备份 `.bak` & 失焦自动保存;文件树/大纲侧栏;Markdown / HTML 分栏预览;字体/缩进设置
- **其他**:外部修改监测(自动重载/询问)、深浅主题(标题栏跟随)、字号缩放(Ctrl+滚轮)、单标签与跨标签光标跳转历史(Ctrl+Shift+←/→ / Alt+←/→)、原生最近文件子菜单、标签右键增强、拖拽 / 命令行 / 文件关联打开(自动还原并置顶聚焦)、单实例

## 下载

从 [Releases](https://github.com/zhangyn/liteEdit/releases) 下载 NSIS 安装包(约 1.7 MB),支持 Windows 10/11。

## 快捷键

| 分类 | 快捷键 | 功能 |
|---|---|---|
| 文件 | Ctrl+N / Ctrl+O / Ctrl+P | 新建 / 打开 / 快速模糊找文件 |
| | Ctrl+S / Ctrl+Shift+S / Ctrl+Alt+S | 保存 / 另存为 / 全部保存 |
| | Ctrl+Shift+P | 打印 / 导出 PDF(带语法着色) |
| | Ctrl+W / Ctrl+F4 | 关闭标签 |
| 编辑 | Ctrl+Z / Ctrl+Y | 撤销 / 重做 |
| | Ctrl+D | 重复当前行 |
| | Ctrl+Shift+K | 删除当前行 |
| | Ctrl+Alt+↑ / ↓ | 上移 / 下移行 |
| | Ctrl+Enter / Ctrl+Shift+Enter | 下方 / 上方插入行 |
| | Ctrl+Shift+U / Ctrl+U | 转大写 / 转小写 |
| | Ctrl+; | 插入日期时间 |
| | Ctrl+Alt+D / Ctrl+Shift+L | 选中下一个 / 全选所有相同词(多光标) |
| | Ctrl+C / Ctrl+X(空选区) | 复制 / 剪切整行 |
| 搜索 | Ctrl+F / Ctrl+H | 查找 / 替换 |
| | F3 / Shift+F3 | 下一个 / 上一个 |
| | Ctrl+G | 转到行 |
| | Ctrl+Shift+F / Ctrl+Alt+L | 在文件中查找 / 按行筛选(日志) |
| 折叠 | Ctrl+Shift+[ / Ctrl+Shift+] | 折叠 / 展开 |
| 书签 | Ctrl+F2 / F2 / Shift+F2 | 切换 / 下一个 / 上一个 |
| 视图 | Ctrl+B | 文件树与大纲侧栏 |
| | Ctrl+Alt+W / Ctrl+Alt+V / Ctrl+Alt+\ | 换行 / 预览 / 左右分屏 |
| | Ctrl+Alt+P / Ctrl+Alt+R / Ctrl+Alt+T | 窗口置顶 / 只读锁定当前标签 / 深浅主题 |
| | Ctrl+= / Ctrl+- / Ctrl+0 / Ctrl+滚轮 | 字号 |
| | Ctrl+M | 显示/隐藏菜单栏 |
| 光标 | Ctrl+Shift+← / → / Alt+← / → | 上一个 / 下一个位置(支持跨标签) |
| 工具 | Ctrl+1~8 | 列表合并(单/双/无)、还原、JSON 格式化/压缩、SQL 格式化/压缩 |
| 帮助 | F1 | 快捷键速查表 |

## 开发

```bash
npm install
npm run tauri dev      # 开发调试
npm run tauri build    # 产出 NSIS 安装包
```

要求:Node 18+、Rust 1.77+、Windows 10/11。

## 结构

```
src/            前端(vanilla TS,无框架)
  main.ts         启动、菜单/快捷键分发、拖放
  tabs.ts         标签模型、打开/保存/关闭
  editor.ts       CodeMirror 6 扩展集、行命令、书签
  langs.ts        语法包懒加载
  encoding.ts     编码探测与换行符处理
  tools.ts        JSON/SQL/列表工具
  sidebar.ts      文件树
  preview.ts      Markdown/HTML 预览
  session.ts      会话与草稿
  watch.ts        外部修改监测
  ...
src-tauri/      Rust 壳(文件命令、原生菜单、编码读写)
```

## 许可

[MIT](LICENSE)

# 星芽岛设计文档 · 源文件说明

根目录中的两个成品文件为：

- `星芽岛_小学生娱乐学习平台_设计文档_v1.0.docx`
- `星芽岛_小学生娱乐学习平台_设计文档_v1.0.pdf`（60 页，目录页码以此 PDF 排版为准）

本目录保存可维护的源文件：

- `content/`：分章 Markdown 正文（01–08 章、附录 A–D）。章节编号、表格与图号均写在正文中。
- `assets/`：封面与 5 张原创示意图（Pillow 程序化绘制）。
- `gen_assets.py`：重新生成封面与示意图。
- `build_doc.py`：把 Markdown 渲染为带封面、目录、页眉页脚的 DOCX。
- `extract_toc_pages.py`：从渲染后的 PDF 中提取标题页码。
- `toc_pages.json`：当前成品对应的标题页码表，使用 Two-pass 方式回填目录。

## 重建流程

1. `python design/gen_assets.py`（需要 Pillow、numpy；仅在修改图时运行）
2. `python design/build_doc.py --out design/_pass1.docx`
3. 用 LibreOffice / Word 将 `_pass1.docx` 转成 PDF，运行：
   `python design/extract_toc_pages.py design/_pass1.pdf --out design/toc_pages.json`
4. `python design/build_doc.py --toc-pages design/toc_pages.json --out "星芽岛_小学生娱乐学习平台_设计文档_v1.0.docx"`
5. 将最终 DOCX 转为 PDF，并用 `extract_toc_pages.py --compare design/toc_pages.json` 核对目录页码。

## 约定

- 正文引用的体积数字以第 7 章为唯一口径；修改内容或预算时，需同步检查第 1、5、6、8 章与附录样例。
- 表格前可用 `<!-- widths: ... -->` 指定列宽百分比；图片用 `[FIGURE: assets/xxx.png | 图号 标题]`。
- 教育口径（2022 年版课标、学段目标）以附录 D 的官方来源为准；修改游戏目标或证据时，先核对来源。

# 项目长期记忆 - tab 工作区

## 项目概况
本工作区用于合并用户的两个 Chrome 扩展：
- **tabnav**（https://github.com/wzhanjun/tabnav）：网址速记，popup 弹窗，自管快捷网址库
- **tabzen**（https://github.com/wzhanjun/tabzen）：新标签页，读 Chrome 书签 + 阅读清单

合并产品暂定名 **TabHub**：新标签页为主界面 + 工具栏弹窗为辅。

## 合并架构决策
- 主界面 = 新标签页（替代 TabZen 的 newtab，纳入 TabNav 的速记能力）
- 弹窗 = 工具栏图标唤出（继承 TabNav 的 popup），快速保存当前页 + 搜速记
- 统一侧边栏导航：网址速记 / 书签浏览 / 待读列表 / 已读列表 / 分组管理
- 全局搜索跨三大数据源（速记 + 书签 + 待读）
- 数据存储保留各自方式：速记→chrome.storage.local；书签/待读→Chrome 原生 API
- 技术栈：Manifest V3，原生 HTML/CSS/JS（与两库一致）
- 兼容：Chrome 120+（readingList API）

## 设计偏好
- 用户先要设计图再实现（"先设计图"）
- 设计图用 Visualizer 内联 SVG 输出（light 主题）

# 07-osu · AI 谱面实验工坊（`osu.qxtime.dev` 筹备中）

> [!CAUTION]
> **AI 生成与严禁上传声明（AI Disclaimer & Strict No-Upload Policy）**
>
> 1. **100% AI 辅助生成声明**：本项目与站点所涉及的谱面均由开源 AI 模型 [OliBomby/Mapperatorinator](https://github.com/OliBomby/Mapperatorinator)（MIT License）生成，不代表人工制谱水准。
> 2. **严禁任何上传行为**：**严禁将本项目、本地脚本或配套 Colab 笔记本生成的任何 `.osu` / `.osz` 谱面上传至 osu! 官方谱面提交系统（Beatmap Submission）、Ranked / Loved 候选池或任何第三方公开谱面平台**，严禁隐瞒 AI 属性或冒充人工谱面。
> 3. **仅限个人私下本地游玩**：所有生成结果仅限用户个人在本地客户端离线娱乐、练习自娱与 AI 技术学习研究使用。
> 4. **无官方关联与版权提示**：本站与 `osu!` / `ppy Pty Ltd` 无任何官方关联；用户自行处理的音频文件版权归原作者及版权方所有，本站不提供任何受版权保护音频的分发。

---

## 目录结构

```text
07-osu/
├── colab/
│   └── mapperatorinator_qxtime.ipynb   # 定制双语 Google Colab 笔记本（免费 T4 跑 V32 + 自动写入 AI 防上传标识）
├── src/
│   └── index.html                      # 站点前端原型（含强制 AI 声明确认、本地 .osu/.osz 拖拽检验与 Colab 入口）
├── _tools/
│   ├── run_local_map.py                # 本机 RTX 4060 一键命令行制谱脚本（自动导出 .osz 并写入 AI 标识）
│   └── start_webui.ps1                 # 本机一键启动 Mapperatorinator 官方 Web UI
├── _engine/                            # [gitignored] 上游 Mapperatorinator 源码与 Python 3.10 CUDA 虚拟环境
├── _test_songs/                        # [gitignored] 放本地测试用的 .mp3 / .ogg 歌曲
├── _test_out/                          # [gitignored] 本地生成的测试 .osz 谱面输出目录
├── NOTICE                              # 上游开源协议与无官方关联声明
└── wrangler.jsonc                      # Cloudflare Workers 预配置（osu.qxtime.dev）
```

## 本地 RTX 4060 测试指南

### 方式 1：命令行一键生成（推荐首次测速）
1. 把一首你想测试的 `.mp3` 或 `.ogg` 歌曲放到 `_test_songs/` 目录里。
2. 在 PowerShell 运行：
   ```powershell
   D:\QX_t1me_plan\07-osu\_engine\.venv\Scripts\python.exe D:\QX_t1me_plan\07-osu\_tools\run_local_map.py "_test_songs\你的歌.mp3" --mode standard --difficulty 5.0
   ```
3. 生成的 `.osz` 会保存在 `_test_out/`，并自动注入 `[AI · Private Only]` 难度后缀与 `DO-NOT-UPLOAD` 标签，直接拖进本地 osu! 即可私下试玩。

### 方式 2：启动官方图形界面 Web UI
```powershell
powershell -ExecutionPolicy Bypass -File D:\QX_t1me_plan\07-osu\_tools\start_webui.ps1
```

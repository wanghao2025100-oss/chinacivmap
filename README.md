# chinacivmap

**China as a grand strategy game — a Civ-style map of China built with real public data.**

🌏 Live: **https://chinacivmap.com**

🌐 The site is available in 8 languages: 简体中文 · 繁體中文 · English · 日本語 · 한국어 · Español · Français · Русский (e.g. [chinacivmap.com/?lang=en](https://chinacivmap.com/?lang=en)).

[English](#english) · [中文](#中文)

https://github.com/user-attachments/assets/fe268bbe-6b16-4c92-9edc-f44883cd4b4c

<sub>Demo: the national map, zooming into eastern China as place names appear, then the Zhejiang province view. If the video doesn't play, see the [animated GIF](screenshots/demo.gif) or open the [live site](https://chinacivmap.com).</sub>

---

## English

### What it is

chinacivmap paints mainland China onto ~20,000 pointy-top hexagons (25 km apart, ~541 km² each) and renders them in the visual language of *Civilization*: painted terrain, resources, wonders, city banners, districts and six yields (food, production, gold, science, culture, faith). Nothing is randomly generated — every hex, city and number comes from public statistics, censuses, satellite rasters and open map data.

It is a Chinese counterpart of Andrej Karpathy's [USA Civilization](https://karpathy.ai/usaciv/), and was built with [Claude Code](https://claude.com/claude-code).

| City view (Shanghai) | Province view (Guangdong, gold lens) |
|---|---|
| ![City view](screenshots/city-shanghai.png) | ![Province view](screenshots/province-guangdong.png) |

| County names on zoom (Hangzhou area) | Change over time (county population, 2020 → 2025) |
|---|---|
| ![Place names](screenshots/labels-hangzhou.png) | ![Timeline](screenshots/timeline-population.png) |

▶ [Watch the full-quality demo video (MP4, 1280×720, 14 s)](screenshots/demo.mp4)

What you can do on the site:

- Pan / zoom the national map; click a city for its city screen (citizens, districts, economy, workforce), click land for its province.
- Switch lenses (terrain, population, income, education, GDP, energy, hazards, …) or paint any numeric field onto the map.
- Read the six yields as real quantities in the top bar (2025 grain output, secondary-industry value added, R&D spending, …); the points behind the rankings are explained in the Almanac.
- Search cities, counties and provinces (Chinese, pinyin initials or full pinyin), share a view by URL, or export a 1600×900 image.
- Zoom in for more place names: province names at the national scale, prefecture-level city names further in, then every county / district name. Labels are placed only inside the viewport, with collision detection against each other, the city banners and the other map labels (toggle: Layers → Place names).
- Compare years with the **Change over time** lenses (population: 2020 census → end-2025; GDP: 2024–2025 for counties and prefectures, 2023–2025 for provinces): drag or play the year slider, switch between value, absolute change and percent change, at county, prefecture or province level. The colour scale is shared across years so frames are directly comparable.
- Open the **Rankings** page from the top bar (all 31 provinces and every city; pick any numeric indicator, sort by any column, click a row to fly there, paint the map by the indicator; year and source shown for each), play the **daily guessing game** and the city duel, or check estimated **high-speed-rail travel times** to Beijing, Shanghai, Guangzhou and Chengdu (an estimate on the OpenStreetMap rail network, not a timetable).
- Switch the interface language from the 🌐 button in the top bar (8 languages). Province, prefecture and county names are romanized consistently (Hanyu Pinyin for English / Spanish / French, Palladius Cyrillic for Russian, Korean transliteration, Japanese kanji); the first visit follows the browser language, and `?lang=xx` in a link picks one. Data proper nouns such as scenic spots and universities, and the advisors' long-form analysis, stay in Chinese.
- Switch to the **3D view** with the 3D button in the bottom-right toolbar: every hex is extruded by its mean elevation (15× vertical exaggeration), and city hexes get tower clusters whose height follows 2025 GDP and population. The current lens colours carry over; drag to pan, right-drag (or two fingers) to rotate, scroll / pinch to zoom; the camera is saved in the link (`3d=` in the URL), and the 2D button switches back. three.js is downloaded only the first time 3D is opened.
- Every city view has **Twin cities**: the 3 most similar prefecture-level cities on 9 indicators (population, GDP per capita, disposable income, secondary / tertiary shares, urbanization, college education, number of universities, mean elevation), standardized nationwide and compared by Euclidean distance, with a similarity score and a side-by-side table. One click makes a 1080×1350 PNG share card (city name, population, GDP, income, the twins and a link that opens straight to this section); each twin can be played against in the **City Duel**, and the duel links back to both cities' twins.
- The **Data Explorer** (🧭 Explore, in the advisors bar) plots any two numeric columns against each other for every county, prefecture, province or 25 km tile, with a sortable table, Pearson r, presets such as "income per capita × education", and optional colouring by province. Drag a box on the scatter plot to highlight those units on the map (the table and CSV export then contain only the selection; Esc clears it); click a tile on the map to mark its unit in the scatter plot. Works with touch on phones; the axes are saved in the link (`ex=` in the URL).

### Data sources

All numbers are public. Each layer documents its method, vintages, spot checks and known gaps in `sources/*.md`; the site's Almanac (📖 → 数据来源) lists every source with URL and licence (`web/data/sources.json`).

| Domain | Main sources | Vintage |
|---|---|---|
| Population | NBS 2025 Statistical Communiqué; provincial / municipal 2025 statistical communiqués; 7th National Population Census (2020); WorldPop 2020 (spatial weights) | 2025 (structure 2020) |
| Economy (gold) | NBS; provincial statistical yearbooks 2025; provincial / municipal 2025 communiqués | 2025 |
| Livelihood | China Statistical Yearbook 2025; provincial / municipal 2025 communiqués; NBS wage releases; China CDC Weekly (life expectancy) | 2025 (some 2024) |
| Census detail | 7th National Population Census (county / city tables) | 2020 |
| Agriculture (food) | NBS 2025 provincial grain output; FAO GAEZ v4 / IFPRI SPAM 2010 (crop pattern); GLW4 2015 (livestock) | 2025 / 2010 / 2015 |
| Energy & mining (production) | NBS 2024–2025; Global Power Plant Database; OpenStreetMap; USGS; Ministry of Natural Resources | 2024–2025 (plants ~2020) |
| Science | NBS / MOST R&D bulletins; Nature Index; institution lists | 2025–2026 |
| Culture & tourism | Ministry of Culture and Tourism 5A list; National Cultural Heritage Administration; UNESCO; ICH lists | 2025–2026 |
| Religion (faith, hidden by default) | OpenStreetMap / Wikidata sites; published survey shares (CSLS 2010, CFPS 2012, CGSS 2009) | 2026 / 2009–2012 |
| Terrain & hazards | ESA WorldCover 2021; elevation / rivers / lakes (Natural Earth, HydroSHEDS); WorldClim 1970–2000; USGS earthquakes; IBTrACS typhoons; JRC flood maps; PM2.5 | 2021 and as noted |
| Transport | CAAC airport statistics 2025; port statistics; OpenStreetMap road and rail network (2026-11) | 2024–2026 |
| Boundaries | Alibaba DataV.GeoAtlas (province / prefecture / county); Natural Earth v5 (land outside China) | DataV ~2022–2023 |

Administrative names were checked against the Ministry of Civil Affairs 2025 county-level code table. Where a 2025 city figure could not be found in an official communiqué, the value is marked **估算 (estimate)** on the site.

### Map notice

- **This project is a data-visualization demo. The map is not a basis for delimiting national boundaries.**
- Boundaries and administrative divisions use DataV.GeoAtlas data. The South China Sea islands, the ten-dash line (including the segment east of Taiwan), the South China Sea inset, Diaoyu Island and its affiliated islands, Zangnan (southern Tibet) and Aksai Chin follow the layout of the **standard map service of the Ministry of Natural Resources of China** (http://bzdt.ch.mnr.gov.cn/).
- This is a **statistical data visualization (schematic map), not a map product that has passed official map review**; national borders and administrative divisions are subject to the national standard map.
- **Anyone redistributing or modifying this project must make sure their use complies with the laws and regulations of their own jurisdiction.**

### Run locally

Requirements: Node.js 18 or newer. The website itself has no build step and no runtime dependencies.

```bash
git clone https://github.com/wanghao2025100-oss/chinacivmap.git
cd chinacivmap
node serve.mjs 5178        # then open http://localhost:5178
```

Rebuilding the data is optional (the built data is already in `web/data/`). The pipeline downloads raw files into `raw/` (not committed, several GB):

```bash
npm install                          # pipeline-only dependencies
node pipeline/<domain>-fetch*.mjs    # download raw data for a domain (see each script header)
node pipeline/<domain>.mjs           # build data/layers/<domain>.json from the cache
node pipeline/80-civ.mjs && node pipeline/85-advisors.mjs && node pipeline/86-cityview.mjs
node pipeline/90-bundle.mjs && node pipeline/92-sources.mjs
```

`SCHEMA.md` describes the data contract between pipeline and front end.

Translations: UI strings are written as `t('中文原文')` in the front end (`web/js/i18n.js`). After adding or changing UI text, run `node pipeline/96-i18n.mjs`: it extracts all keys to `i18n/_keys.json`, reports missing translations per language, and builds `web/data/i18n/*.json`. Add the missing entries to `i18n/<lang>.json` (Traditional Chinese is converted automatically with OpenCC); place-name rules live in `pipeline/i18n-names.mjs`.

### Tech stack

- **Front end:** plain HTML, CSS and JavaScript ES modules — no framework, no bundler. The map is drawn with the Canvas 2D API (procedurally painted terrain tiles, banners and overlays); the optional 3D view uses three.js r160 (vendored as `web/js/three.js` and `web/js/orbit.js`, MIT, loaded on demand). Self-hosted Noto Serif SC subset font.
- **Data pipeline:** Node.js scripts (`pipeline/`), using `shapefile`, `geotiff`, `cheerio`, `papaparse`, `adm-zip`, `pinyin-pro`, `opencc-js`, `subset-font`.
- **Projection & grid:** Albers equal-area conic (25°N / 47°N), axial hex coordinates (`lib/grid.mjs`).
- **Hosting:** any static host (the live site uses Cloudflare Pages). Before publishing, `npm run build` copies `web/` to `dist/site/`, stamps every js / css / data / font reference with `?v=<git short hash>` and writes cache headers (pages revalidate, versioned assets cache for a year). `npm run deploy` builds and deploys to Vercel and Cloudflare Pages.

### Repository size and Git LFS

The repository is about 95 MB, mostly JSON data (`data/` ≈ 47 MB, `web/data/` ≈ 45 MB). The largest single file is about 7.3 MB, well under GitHub's 100 MB per-file limit, so **Git LFS is not needed**.

### License

- **Code:** MIT License (see `LICENSE`).
- **Data:** the files in `data/` and `web/data/` are derived from third-party sources and keep their original licences — e.g. OpenStreetMap data under **ODbL 1.0** (© OpenStreetMap contributors), Wikipedia-derived data under **CC BY-SA 4.0**, WorldPop / ESA WorldCover under **CC BY 4.0**, FAO GAEZ under **CC BY-NC-SA 3.0 IGO**, Natural Earth in the public domain, and Chinese government statistics as public information with attribution. See `web/data/sources.json` for the full list.
- **Font:** Noto Serif SC, SIL Open Font License 1.1 (`web/fonts/LICENSE-OFL.txt`).
- **three.js** (`web/js/three.js`, `web/js/orbit.js`): MIT License, © 2010–2023 three.js authors (license header kept in the file).

### Acknowledgements

- [Andrej Karpathy](https://karpathy.ai/) for [USA Civilization](https://karpathy.ai/usaciv/), which inspired this project. The code and graphics here are an independent implementation; no code or art from the original was copied.
- Everyone who publishes open data: the National Bureau of Statistics of China and provincial / municipal statistics bureaus, OpenStreetMap and Wikipedia contributors, Natural Earth, WorldPop, ESA, FAO, USGS and the other sources listed above.
- Built with [Claude Code](https://claude.com/claude-code).

---

## 中文

### 项目简介

中华文明地图（chinacivmap）把中国大陆切成约两万个尖顶六边形（中心距 25 公里，每格约 541 平方公里），用《文明》的视觉语言来呈现：手绘风格的地形、资源、奇观、城市横幅、城区，以及食物、生产力、金币、科技、文化、信仰六种产出。地图上没有任何随机生成的内容，每一格、每座城市、每个数字都来自公开的统计公报、人口普查、卫星栅格和开放地图数据。

本项目受 Andrej Karpathy 的 [USA Civilization](https://karpathy.ai/usaciv/) 启发，是它的中国版，使用 [Claude Code](https://claude.com/claude-code) 构建。

在线地址：**https://chinacivmap.com**

网站支持 8 种语言：简体中文 · 繁體中文 · English · 日本語 · 한국어 · Español · Français · Русский（例如 [chinacivmap.com/?lang=ja](https://chinacivmap.com/?lang=ja)）。

| 城市视图（上海） | 省视图（广东，金币视角） |
|---|---|
| ![城市视图](screenshots/city-shanghai.png) | ![省视图](screenshots/province-guangdong.png) |

| 放大后的区县地名（杭州一带） | 时间对比（区县人口变化率，2020 → 2025） |
|---|---|
| ![地名](screenshots/labels-hangzhou.png) | ![时间对比](screenshots/timeline-population.png) |

▶ [观看高清演示视频（MP4，1280×720，14 秒）](screenshots/demo.mp4)

网站上可以：

- 平移、缩放全国地图；点城市打开城市视图（市民、城区、经济、就业），点陆地打开所在省份。
- 切换视角（地形、人口、收入、学历、GDP、能源、灾害……），或把任意数值字段涂到地图上。
- 在顶栏看六项产出对应的真实数量（2025 年粮食产量、第二产业增加值、R&D 经费……）；排行用的「点数」在百科里有说明。
- 搜索城市、区县、省份（支持汉字、拼音首字母、全拼），用链接分享当前视图，或导出 1600×900 图片。
- 随缩放显示更多地名：全国看省名，放大后显示地级市名，再放大显示全部区县名。只排视口内的地名，并与城市横幅、其他地图标注互相避让、不重叠（「图层 → 地名（随缩放）」可关闭）。
- 用「时间对比」视角看变化：人口（2020 七普 → 2025 年末）、GDP（区县 / 地级市 2024–2025，省 2023–2025）。拖动或播放年份滑块，可切换数值、变化量、变化率，按区县、地级市或省上色；各年份共用一个色阶，切换年份颜色可直接比较。
- 从顶栏打开「排行」（31 个省级单位与全部城市两个榜；可选任意数值指标，点表头升降序，点一行飞到地图并选中，可按指标给地图上色，每个指标注明年份与来源），玩「每日一猜」和城市对决，或查看到北京、上海、广州、成都的**高铁通达时间（估算）**（基于 OpenStreetMap 铁路线网推算，不是时刻表）。
- 点顶栏 🌐 切换界面语言（简体中文、繁體中文、English、日本語、한국어、Español、Français、Русский）。省、市、县名按统一规则转写：英 / 西 / 法用汉语拼音，俄文用巴拉第转写，韩文按外来语标记法，日文用日文汉字；首次访问按浏览器语言选择，链接里的 `?lang=xx` 可指定语言。景点、大学等数据专名和顾问团的长篇分析保留中文。
- 点右下角工具条的「3D」切换到**立体视角**：每个六边形按格内平均海拔挤出成柱体（竖向夸张 15 倍），城市格按 2025 年 GDP 与人口叠加楼群高度；沿用当前视角的配色，拖动平移、右键拖动（或双指）旋转、滚轮 / 双指缩放，镜头位置写进分享链接（地址里的 `3d=`），点「2D」切回平面。第一次打开 3D 时才下载 three.js。
- 城市视图里有「**孪生城市**」：按 9 项指标（常住人口、人均 GDP、人均可支配收入、第二 / 第三产业占比、城镇化率、大学文化程度、高校数、平均海拔）在全国标准化后算欧氏距离，列出最相似的 3 座城市、相似度和逐项对比表。一键生成 1080×1350 的分享卡片（PNG，含城市名、人口 / GDP / 收入三项核心数据、孪生城市和直达本节的链接）；每个孪生城市都能直接进入「城市对决」，对决答题后也能跳到两座城市的孪生城市。
- **数据探索器**（顾问团选择条里的「🧭 探索」）：任选两个数值列，对全部区县、地级、省级单位或 25 km 地块画散点图，附可排序表格、Pearson r、「人均收入 × 教育水平」等常用组合，可按省份着色。在散点图上拖框「框选」，地图高亮这些单位，表格与 CSV 导出只剩框选结果（Esc 清除）；点地图上的格，散点图标出它所属的单位。手机可用手指框选；X / Y 写进分享链接（地址里的 `ex=`）。

### 数据来源

所有数字都来自公开数据。每个领域的方法、年份、抽查结果和已知缺口写在 `sources/*.md`；网站「百科 → 数据来源」逐条列出每个来源的网址和许可（`web/data/sources.json`）。

| 领域 | 主要来源 | 年份 |
|---|---|---|
| 人口 | 国家统计局 2025 年统计公报；各省、市 2025 年统计公报；第七次全国人口普查（2020）；WorldPop 2020（格内分摊权重） | 2025（结构为 2020） |
| 经济（金币） | 国家统计局；各省 2025 年统计年鉴；各省、市 2025 年统计公报 | 2025 |
| 民生 | 《中国统计年鉴2025》；各省、市 2025 年统计公报；国家统计局工资数据；China CDC Weekly（预期寿命） | 2025（部分 2024） |
| 普查明细 | 第七次全国人口普查分县、分市资料 | 2020 |
| 农业（食物） | 国家统计局 2025 年分省粮食产量；FAO GAEZ v4 / IFPRI SPAM 2010（作物空间格局）；GLW4 2015（牲畜） | 2025 / 2010 / 2015 |
| 能源与矿产（生产力） | 国家统计局 2024–2025；全球电厂数据库；OpenStreetMap；美国地质调查局；自然资源部 | 2024–2025（电厂底表约 2020） |
| 科技 | 国家统计局、科技部 R&D 经费公报；Nature Index；科研机构名录 | 2025–2026 |
| 文化与旅游 | 文化和旅游部 5A 级景区名录；国家文物局；联合国教科文组织；非遗名录 | 2025–2026 |
| 宗教（信仰，默认隐藏） | OpenStreetMap / Wikidata 场所点位；已发表的调查比例（CSLS 2010、CFPS 2012、CGSS 2009） | 2026 / 2009–2012 |
| 地形与灾害 | ESA WorldCover 2021；高程、河流、湖泊（Natural Earth、HydroSHEDS）；WorldClim 1970–2000；USGS 地震；IBTrACS 台风；JRC 洪水；PM2.5 | 2021 及各自年份 |
| 交通 | 民航局 2025 年机场统计；港口统计；OpenStreetMap 路网（2026-11） | 2024–2026 |
| 边界 | 阿里云 DataV.GeoAtlas（省 / 地 / 县三级）；Natural Earth v5（境外陆地） | DataV 约 2022–2023 |

行政区划名称已按民政部 2025 年县以上行政区划代码表核对。2025 年城市人口查不到官方公报值的，网站上标注「估算」。

### 地图说明

- **本项目为数据可视化演示，地图不作为国界划定依据。**
- 国界与行政区划采用 DataV.GeoAtlas 边界数据；南海诸岛、十段线（含台湾岛以东一段）、南海诸岛附图、钓鱼岛及其附属岛屿、藏南、阿克赛钦的表示，参照**自然资源部标准地图服务**（http://bzdt.ch.mnr.gov.cn/）的版式。
- 本图为**统计数据可视化示意图，非地图审核成品**，国界线与行政区划以国家标准地图为准。
- **使用者如需二次分发或修改，须自行确保符合所在地法律法规。**

### 本地运行

需要 Node.js 18 或更新版本。网站本身不需要构建，也没有运行时依赖。

```bash
git clone https://github.com/wanghao2025100-oss/chinacivmap.git
cd chinacivmap
node serve.mjs 5178        # 然后打开 http://localhost:5178
```

重建数据是可选的（构建好的数据已在 `web/data/`）。数据管线会把原始文件下载到 `raw/`（不提交，体积为 GB 级）：

```bash
npm install                          # 仅数据管线需要
node pipeline/<领域>-fetch*.mjs       # 下载某个领域的原始数据（见各脚本开头说明）
node pipeline/<领域>.mjs              # 由缓存生成 data/layers/<领域>.json
node pipeline/80-civ.mjs && node pipeline/85-advisors.mjs && node pipeline/86-cityview.mjs
node pipeline/90-bundle.mjs && node pipeline/92-sources.mjs
```

`SCHEMA.md` 是数据管线与前端之间的数据约定。

多语言：前端界面文字一律写成 `t('中文原文')`（`web/js/i18n.js`）。新增或修改界面文字后运行 `node pipeline/96-i18n.mjs`：它把全部词条提取到 `i18n/_keys.json`、列出各语言缺译的条目，并生成 `web/data/i18n/*.json`。把缺的译文补进 `i18n/<语言>.json` 即可（繁体由 OpenCC 自动转换）；地名转写规则在 `pipeline/i18n-names.mjs`。

### 技术栈

- **前端**：原生 HTML、CSS、JavaScript ES 模块，不用框架、不用打包工具。地图用 Canvas 2D 绘制（程序化手绘地块、城市横幅、叠加层）；可选的 3D 视角用 three.js r160（随仓库附带 `web/js/three.js` 与 `web/js/orbit.js`，MIT 许可，按需加载）。自托管 Noto Serif SC 子集字体。
- **数据管线**：Node.js 脚本（`pipeline/`），用到 `shapefile`、`geotiff`、`cheerio`、`papaparse`、`adm-zip`、`pinyin-pro`、`opencc-js`、`subset-font`。
- **投影与网格**：Albers 等积圆锥投影（标准纬线 25°N / 47°N），轴向六边形坐标（`lib/grid.mjs`）。
- **部署**：任意静态托管均可（线上站点使用 Cloudflare Pages）。发布前用 `npm run build` 把 `web/` 构建到 `dist/site/`：自动用 git 短哈希生成版本号，给所有 js / css / 数据 / 字体引用加 `?v=版本号`，并生成缓存头（页面每次确认，带版本号的资源长缓存）。`npm run deploy` 构建并部署到 Vercel 与 Cloudflare Pages。

### 仓库体积与 Git LFS

仓库约 95 MB，主要是 JSON 数据（`data/` 约 47 MB，`web/data/` 约 45 MB）。最大的单个文件约 7.3 MB，远低于 GitHub 单文件 100 MB 的上限，**不需要 Git LFS**。

### 许可

- **代码**：MIT 许可（见 `LICENSE`）。
- **数据**：`data/` 与 `web/data/` 中的数据派生自第三方来源，沿用各自原许可，例如 OpenStreetMap 数据为 **ODbL 1.0**（© OpenStreetMap 贡献者），维基百科派生数据为 **CC BY-SA 4.0**，WorldPop / ESA WorldCover 为 **CC BY 4.0**，FAO GAEZ 为 **CC BY-NC-SA 3.0 IGO**，Natural Earth 为公有领域，中国政府统计数据为注明出处的公开信息。完整列表见 `web/data/sources.json`。
- **字体**：Noto Serif SC，SIL Open Font License 1.1（`web/fonts/LICENSE-OFL.txt`）。
- **three.js**（`web/js/three.js`、`web/js/orbit.js`）：MIT 许可，© 2010–2023 three.js authors（文件内保留许可声明）。

### 致谢

- 感谢 [Andrej Karpathy](https://karpathy.ai/) 的 [USA Civilization](https://karpathy.ai/usaciv/)，本项目的灵感来源。本项目代码与图形为独立实现，未复制原作代码或美术素材。
- 感谢所有公开数据的发布者：国家统计局及各省、市统计局，OpenStreetMap 与维基百科贡献者，Natural Earth、WorldPop、ESA、FAO、USGS 等。
- 使用 [Claude Code](https://claude.com/claude-code) 构建。

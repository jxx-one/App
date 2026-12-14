# 日余 · DailyPocket

一款简洁的中文 iPhone 记账与每日预算 App。用 Windows 编辑、用 GitHub Actions 的 macOS Runner 编译 iOS；账本只保存在本机，不上传云端。

## 功能

- 设定一笔预算和开始／结束日期，最多 366 天。
- 今日额度按“剩余计划余额 ÷ 还剩天数”每日滚动重算；精确到分，不能整除的余分留给后面的日子。
- 顶部「今天还能花」显示**今天真正剩下的钱**，每记一笔、改一笔都会立刻变化。
- 记录带有日期、分类和备注的消费；先提示今天是否会超额。仍确认记账后，自动调整今天及以后每天的额度。
- **快速记账**：主界面一排常用支出（早餐 ¥8、午餐 ¥25、地铁 ¥5、咖啡 ¥15），点一下就进账，标题条会显示「点此撤销」，5 秒内点一下即可回退。
- **补记**：记账页有「昨天 / 前天 / 今天」快捷按钮，补记过去的消费不用翻日历。
- **超出可以指定天数补回来**：这笔会让今天超支时，确认框里多一行「用 N 天补回来」。补回不是再扣一次钱，而是把这 N 天的额度压低；N 天结束后水位自动回到原水平，不会让整个剩余期都被拉低一截。删掉或修改那笔账单，补回会自动取消。
- **桌面小组件**：显示「今天还能花」，小号/中号两种尺寸，深色模式适配。
- **修改已记的账单**：点任意一条记录就能改金额、日期、分类、备注，或直接删除，额度随即重算。
- **中途加钱 / 扣减**：预算页可以把发工资、临时补贴加进本期总额，也能扣减；剩余与每日额度同步重算。
- **大额支出分摊**：一笔支出可勾选分摊到 2–366 天，钱一次花出去，预算按天摊开，不会把当天额度一下砸穿。
- **自绘中文日历**：日期选择器是 App 自己的，年月、星期全中文，不受手机系统语言影响；页面缩放固定，捏合与双击都不会放大。
- **日历热力图**：日历格子按当天实际花掉的钱，与**那一天的真实额度**相比自动加深颜色（浅绿 → 深绿），超出当天额度的日子标成珊瑚色。真实额度和首屏「今天还能花」用的是同一套滚动算法，所以前几天多花了、某天有补回，颜色都会跟着变准。今天和选中日期用描边表示热度，底色仍保留「今天／已选中」的辨识；底下有一行图例说明，选日期时一眼看出哪天花超了。
- **账单搜索与筛选**：全部账单页顶部有搜索框（找备注、分类或金额，金额按「元」匹配，搜 `38` 就能搜到 ¥38.00）、分类筛选条，以及起止日期范围；下方实时显示「筛出几笔 / 一共几笔 · 合计多少钱」，一键清除筛选。
- **计算器式金额输入**：记账金额、总预算、中途加钱／扣减三个金额框都能直接写算式，例如「8+25+12」，下方会实时显示「= ¥45.00」；旁边还有「＋ 加 / － 减 / ⌫ / 清空」快捷键，方便边走边算。连按运算符会替换而不是叠加（不会拼出 `8++25`），数字中间打空格会提示算式无效而不是被悄悄合并（`8 25` 不会被算成 825 元）。单个金额的写法与以前完全一致。
- **深色模式**：跟随系统深浅色自动切换，主界面、弹层、日历、账单列表和桌面小组件都有深色配色；启动瞬间就按当前外观给出正确的顶栏底色，不会先闪一下浅色。
- 浏览完整额度计划和近期／全部账单；删除一笔时立即重算。
- 计划按本机日期运行，支持离线使用。以原生 iOS Application Support 文件保存数据，网页演示模式才使用本机浏览器 LocalStorage。
- 当开始或结束日期调整会使已有账单跑到新计划之外，App 会先提示并由你选择是否继续；仅会移除范围外的账单。

**预算是自我管理参考，不是银行／支付记录。请自行核对金额；超额提示不阻止你记下消费。**

说明：勾选分摊后，「本期已花」显示的是**预算已经占用掉的金额**（按天累计），不是钱包里一次扣掉的总额；账单条目上仍显示这笔的真实金额和“分摊 N 天”。

### 桌面小组件的两个硬限制（务必先看）

1. **小组件不能跑网页代码**，所以它不重算预算，只显示主 App 算好的结果。主 App 每次打开/记账都会把快照写进 App Group 共享容器（`group.com.dailypocket.app/widget.json`）。**不打开 App，小组件不会更新**；跨天没开 App，它会显示「打开日余更新」而不是昨天的数字。
2. **App Groups 需要付费开发者账号**。免费 Apple ID 自签（Sideloadly + 免费账号）通常不包含 App Groups 能力，此时小组件会一直停在「打开日余同步」——这不是 bug，是签名权限限制。主 App 一切功能不受影响。

## 在 Windows 上编辑

1. 解压 `DailyPocket.zip`，确保 `Web`、`iOS`、`Assets.xcassets`、`.github` 和 `project.yml` 都在项目根目录内。
2. 推荐用 VS Code 打开该文件夹。前端文件在 `Web/`；原生 SwiftUI 源码在 `iOS/`。
3. Windows 没有 Apple 的 iOS SDK 和 Xcode，所以本地不能编译或直接安装 iPhone App。将项目推送到 GitHub，由 GitHub 的 macOS Runner 编译。

若本机已安装 Node.js 22 或更新版本，在项目根目录可检查计算规则与界面接线（43 项检查）：

```powershell
node --test "tests/**/*.test.js"
```

## 上传到 GitHub 并获取构建产物

1. 在 GitHub 创建一个空的新仓库。**避免公开发布个人账本**：源码不含数据，但后续不要把 `ledger.json` 或个人账单附加到仓库或问题反馈。
2. 安装 Windows 版 [Git](https://git-scm.com/download/win)。在项目根目录（能看到 `project.yml`、`Web`、`iOS` 的那一层）打开 PowerShell **或 CMD**，**逐行输入并回车**（每行一条命令，不要把多条写在同一行：CMD 不认分号 `;`）：

```bat
git init -b main
git add .
git commit -m "Initial DailyPocket iOS app"
git remote add origin https://github.com/你的用户名/你的仓库名.git
git push -u origin main
```

   如果你已经建过仓库，跳过 `git init -b main`。`git commit` 若提示需要身份，先执行：
   `git config --global user.name "你的名字"` 和 `git config --global user.email "你的邮箱"`。
   若 push 报 `Recv failure: Connection was reset`（国内网络常见），说明需要代理，例如 Clash 默认端口：
   `git config --local http.proxy http://127.0.0.1:7890`，成功后可 `git config --local --unset http.proxy` 取消。
   项目自带 `.gitattributes`，保证 `iOS/WebResources.sh` 在任何系统上都是 LF，不会因为换行变成 CRLF 而在 macOS 上执行失败。

3. 打开 GitHub 仓库的 **Actions** 标签，进入 **DailyPocket iOS** 工作流。每次推送会自动跑 JavaScript 测试、生成 Xcode 工程、在 macOS 上构建，并发布一个保留 30 天的构建产物。
4. 打开最新运行，向下到 **Artifacts**，下载 `DailyPocket-unsigned-ipa`；解压后可看到 `DailyPocket-unsigned.ipa`。
5. **该 IPA 未签名，只用于后续签名，不可直接在 iPhone 安装。** 需要有效的 Apple Development 证书／签名配置与受信任的安装途径。安全的选择是在你自己的电脑上用 macOS/Xcode 签名；也可以自行配置 GitHub Actions 签名，但那需在仓库 Secrets 中保存个人证书和密码。请勿把证书、私钥、密码或 provision profile 放进源码或公共仓库。
6. 想要在真机安装并获得自动更新，一般需要 Apple Developer 账号、签名证书与 provisioning profile。免费个人账号通常需要重新签名／安装，且有账号和签名有效期限制。

### GitHub Actions 运行规则

`.github/workflows/ios.yml` 在 `push` 或手动触发时运行。使用 Apple macOS Runner、Xcode 与 XcodeGen，生成未签名 iOS Device archive，再打包上传 Artifact。此工作流**不在 GitHub 代你创建 Apple 签名、TestFlight 或 App Store 发布流程**。仓库设置须保持 Actions 启用，macOS Runner 需可用。

## 开发和验证说明

- 最低部署版本：iOS 16。
- 前端：无第三方运行时依赖，使用原生 WebKit 本地加载。
- 数据：原生 App 将版本化 JSON 原子保存到 iOS Application Support；网页预览用 LocalStorage。不会把你的预算提交到网络。
- 额度计算器在 `Web/budget.js`；Node 测试位于 `tests/budget.test.js`（金额与日期规则）与 `tests/app.test.js`（离线资源、选择器、中文化等接线检查）。
- 已在 Windows 完成：43 项 JavaScript 检查全通过；界面在浏览器中以 390×844 的 iPhone 视口检查过无横向溢出，并实际走通「设预算 → 记账 → 超额确认 → 后续额度重算 → 删除账单 → 修改计划日期」全流程；另在浏览器中实测了账单搜索（按备注／分类／金额）／分类筛选／日期筛选与清除筛选、日历热力图按**当日真实额度**分档上色（今天描边可见）、三个金额框的算式输入与「8+25+12」记账成功，并用强制深色的副本实测了深色配色与热力图四档的观感。
- 未能验证：Swift 编译、签名与 iPhone 真机运行需要 Apple macOS／Xcode 环境，本机没有 iPhone 编译器、Xcode 或真机，这部分要由 GitHub Actions 的 macOS Runner 首次执行后才能确认。深色模式涉及的三处 iOS 改动（移除强制浅色、WebView 背景色随系统切换、兜底页配色）只做了文本级静态检查，观感需在 macOS／真机上确认。

## 隐私

项目没有注册、分析 SDK 或网络同步功能。用户账本写入 App 沙盒；所有源码与 GitHub Actions 脚本均未包含用户账本内容。项目的 GitHub 仓库可设为 private；请不要提交构建时导出的账本或 Apple 凭据。

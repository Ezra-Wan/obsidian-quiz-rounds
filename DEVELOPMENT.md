# Quiz Rounds 开发说明

## 构建和测试

使用 Node.js 24。构建、测试和打包只依赖 Node 内置模块，无需安装第三方依赖。

| 在仓库根目录运行 | 结果 |
| --- | --- |
| `npm run build` | 从 `src/` 生成安装目录 |
| `npm test` | 构建并执行本仓库测试 |
| `npm run check` | 只读比较源码与已生成文件。先构建一次 |
| `npm run package` | 生成 ZIP，随后重新计算并逐字节核对 |
| `npm run build:skins` | 单独构建可选的 Rounds Skins 插件目录和 ZIP |
| `npm run check:skins` | 只读核对已构建的皮肤目录和 ZIP |

Quiz 安装包只含插件目录下的 `main.js`、`manifest.json`、`styles.css` 和 `SKILL.md`。覆盖更新时，保留库内的设置和练习记录。改动源码后重新构建。构建脚本会检查循环依赖、找不到的模块和未接入的源码。

生成目录为 `dist/yiji-practice/`。设置环境变量 `RECALL_ROUNDS_ENTRY` 为 Recall Rounds 构建后的 `main.js` 路径，再运行 `npm test` 可以加测联动。

- 判分和题序在 `src/engine.js`，答题、翻页和草稿在 `src/session.js`。
- `src/quiz-presenter.js` 生成当前页的数据并验证动作。原生顶栏、选项和答题窗口在 `src/ui.js`、`src/order-menu.js`、`src/practice-modal.js`。按键单独由 `src/shortcuts.js` 处理。
- `src/quiz-check.js` 用于检查导入的题目。安装目录中可运行 `node main.js --check "题库.md" --summary`。

## 错题与触控

- 普通错题连续答对三次移出，选过「不知道」的本轮需四次。答错时重计次数，历史错误数保留。
- `src/engine.js` 用 `lastAt` 和可选的 `spacedWins` 安排移出后的抽查。满 24 小时后的正确作答在任意模式下都算一次，最多记三次。同样的答题时间、同一候选池内，抽取权重依次为普通题的 8、4、2、1 倍。这里的权重用于抽签，实际出现频次还受题库大小、慢答和穿插间隔影响。
- 没有 `spacedWins` 的旧记录从零开始。缺失答题时间的旧记录沿用原来的轮内间隔，等下次作答再记录时间。加载时不重写记录。
- `src/history-loop.js` 识别触屏和笔输入。只有从键盘图标发起的一笔手势才会处理，普通点按、滚动和鼠标照常工作。手势和实体键盘共用一个历史入口。

## 皮肤接口 v1

一份皮肤可以只换配色，也可以自己画 Learn、答题框或题旁控件。Quiz 和 Recall 独立安装。在同一个库里，两边共用一次注册和一次选择。

[Rounds Skins](skins/README.md) 提供 A 到 O 共 15 套外观，演示如何通过 v1 注册配色，配合插件样式表保留三个原生界面。它单独安装，Quiz 和 Recall 都不依赖它。

### 先试一份配色

下面是一个独立 Obsidian 插件的 `main.js`。把它和该插件自己的 `manifest.json` 一起安装。启用后，到 Learn 的「个性化 → 皮肤」里选择「松墨」。只有默认皮肤时，这一行会隐藏。

```js
const { Plugin } = require('obsidian')

module.exports = class Pine extends Plugin {
  onload() {
    const workspace = this.app.workspace
    let attached
    let remove
    const connect = api => {
      if (api.version !== 1 || api === attached) return
      remove?.()
      remove = api.registerSkin({
        api: 1, id: 'example.pine', name: '松墨',
        variables: {
          '--rr-quiz': '#7766cd', '--rr-recall': '#22896f',
          '--rr-warning': '#cb7e31', '--rr-mark1': '#22896f',
          '--rr-solid': '#5945aa', '--rr-radius': '6px'
        }
      })
      attached = api
    }
    this.register(() => remove?.())
    this.registerEvent(workspace.on('rounds:skins-ready:v1', connect))
    workspace.trigger('rounds:skins:v1', connect)
  }
}
```

主动请求覆盖 Rounds 先启动的情况，监听就绪事件覆盖皮肤先启动和 Rounds 重载的情况。作者只需要注册，由使用者选择。停用皮肤时回到默认，重新加载同一 ID 会恢复原选择。手动选回默认会取消记忆。

| 方法 | 返回值或用途 |
| --- | --- |
| `registerSkin(definition)` | 返回注销函数。重复 ID、保留名 `default` 和不兼容版本会报错 |
| `list()` / `active()` | 返回可选的 `{id, name}` 列表和当前 ID |
| `select(id)` / `reset()` | 切换或恢复默认。找不到的 ID 返回 `false` |
| `subscribe(fn)` | 列表或选择变化时收到当前 ID，返回取消订阅函数 |

ID 使用字母、数字、点、连字符或下划线，以字母或数字开头，最长 96 个字符。建议用作者名加皮肤名，例如 `example.pine`。仅在信任皮肤提供方时启用它。提供方拥有普通 Obsidian 插件权限。Rounds 不会执行笔记中夹带的脚本，也不会自动加载库里的 HTML 或 JSON。

### 用自己的界面

在上面 `registerSkin` 的参数里加入以下字段即可替换答题框。这个例子只放了题目、选项、反馈和主按钮，刻意省去了翻页等操作。按钮可直接写 `data-action`，也可以在 `bindings` 里把现有元素的选择器映射到动作。

```js
views: {
  quiz: `
    <h2 data-field="stem"></h2>
    <button data-repeat="choice" data-action="choice">
      <b data-field="letter"></b> <span data-field="text"></span>
      <span data-field="mark"></span>
    </button>
    <p data-field="summary"></p>
    <div data-part="solution" data-field="solution"></div>
    <button id="go" data-field="primary"></button>
    <button data-action="restart">再来一轮</button>
    <button data-action="close">关闭</button>`
},
bindings: { quiz: { '#go': 'confirm' } },
css: `
  [data-view="quiz"] { padding: 1rem; color: var(--rr-text) }
  [data-action="choice"] { display: block; margin-block: .5rem }
  [aria-pressed="true"] { outline: 2px solid var(--rr-accent) }
  [data-state="summary"] #go,
  [data-action="restart"]:disabled { display: none }
`
```

- 省略某个视图，沿用默认界面。指定空字符串会得到空视图。作者可以只放自己需要的按钮。未识别的动作不会执行。模板渲染抛错时，该处恢复默认。
- 字符串模板支持常用排版元素、按钮和内嵌 SVG。脚本、事件属性和不在支持范围内的标签会移除。动态内容使用 `data-field`。只读的值来自当前页面。交卷前不会向皮肤传入正确选项或解析。
- 需要其他控件时，把对应视图写成函数 `({root, state, dispatch}) => { … }`。在 `root` 内创建元素，可返回清理函数。每次重绘都会替换旧视图，旧按钮随即失效。使用 `dispatch('choice', 1)` 选择第二项，用 `dispatch('confirm')` 提交。直接打开菜单时要传锚点，如 `dispatch('mode', null, button)`。
- 模板的 `css` 仅作用于自定义视图内部。默认界面可用 `variables` 传入以 `--rr-` 开头的字符串，或用 Obsidian CSS 片段按 `[data-rounds-view="quiz"] [data-action="mode"]` 等选择器调整。根元素同时标有 `data-rounds-skin`，控件有 `data-rounds-part` 或 `data-action`。外部样式不能穿透自定义视图的 Shadow DOM。

### 视图、字段和动作

| 视图 | 可以读取的内容 | 操作 |
| --- | --- | --- |
| `quiz` 答题框 | `title`、`modeName`、`wrongOnly`、`kind`、`count`、`stem`、`progress`、`summary`、`solution`、`canConfirm` | `choice`、`unknown`、`confirm`、`prev`、`next`、`home`、`mode`、`wrong`、`keys`、`restart`、`close` |
| `learn` 分组列表 | `title`、`sections`。每类有 `kind`、`normalName`、`savedName`、`filtered`、`groups` | 类别内用 `all`、`saved`、`create`。组内用 `edit`、`details`、`start`、`remove`。面板提供 `settings`、`move`、`fold`、`import` |
| `recall` 题旁控件 | `title`、`level`、`star`、`hasNote`、`skipped`、`canSkip`、`skipName` | `mark1`、`mark2`、`mark3`、`star`、`note`、`skip` |

答题框内，`data-repeat="choice"` 为每个选项生成一份元素，字段有 `letter`、`text`、`mark`、`state`、`selected`。函数视图从 `state.choices` 取值，选项下标从 0 开始。顺序可直接传 `dispatch('mode', 'mix')`，支持 `order`、`random`、`mix`。错题范围用 `wrong` 单独切换。键位用 `keys`，可传 `1234`、`QWER` 或 `ASDF`。

Learn 里，把 `data-repeat="group"` 放在 `data-repeat="section"` 内。每组有 `id`、`name`、`numerator`、`denominator`、`total`、`progress`、`enabled`。用 `data-part="fill"` 读取进度条宽度。函数视图传 `dispatch('start', {kind: section.kind, id: group.id})`。同名组按插件类型和组 ID 区分。设置、确认、冲突处理和原文编辑由插件保留。

| 用途 | 可覆盖的变量 |
| --- | --- |
| Learn | `--rr-quiz`、`--rr-recall`、`--rr-warning`、`--rr-group-bg`、`--rr-group-line` |
| 答题 | `--rr-text`、`--rr-muted`、`--rr-bg`、`--rr-line`、`--rr-solid`、`--rr-warning`、`--rr-correct`、`--rr-wrong` |
| 字号和尺寸 | `--rr-title`、`--rr-stem`、`--rr-icon`、`--rr-hit`、`--rr-pad`、`--rr-radius` |
| 题旁三次打卡 | `--rr-mark1`、`--rr-mark2`、`--rr-mark3` |

### 两个仓库的兼容性

`src/skin-registry.js`、`src/skin-renderer.js`、`src/skin-groups.js` 分别负责注册、绘制和分组操作。两份安装包各自带齐这三个文件的代码。调整公共接口时，分别执行两个仓库的测试，并检查只启用 Quiz、只启用 Recall 和两边同时启用三种情况。

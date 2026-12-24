# Cone Deck for GPT

Search your prompts and uploads in a [ChatGPT](https://chatgpt.com/) conversation, then jump straight to them from the right side of the page.

**[Download for Chrome · 下载最新版插件 (ZIP)][download]** · [Installation](#install-in-chrome) · [Updates](#update-an-existing-installation) · [Releases][releases]

This link downloads the latest stable release of the extension for desktop Chrome. Extract the ZIP and load the folder in Chrome. No build tools are needed.

<details>
<summary>中文安装与更新说明</summary>

**首次安装**

1. 下载最新版独立安装包 [`cone-deck-gpt.zip`][download]，解压到一个单独的文件夹。Chrome 会从这里读取插件，安装后请保留这个文件夹。
2. 在电脑上的 Chrome 地址栏输入 `chrome://extensions/`，按回车。
3. 打开右上角的**开发者模式**（Developer mode），点击左上角的**加载已解压的扩展程序**（Load unpacked）。
4. 选择直接包含 `manifest.json` 的文件夹。如果 Chrome 提示找不到清单文件，打开解压目录，找到 `manifest.json` 所在的那一层。
5. 确认扩展列表中出现 **Cone Deck for GPT**。保存草稿后刷新 [ChatGPT](https://chatgpt.com/)，打开一条已有提问的对话。

页面右侧会出现导航列表或一列圆点。点击圆点上方的按钮可展开列表。如果长对话里缺少早期提问，点击列表左下角的**加载全部**。

**更新已有版本**

1. [下载最新版安装包][download]并解压，把里面的文件复制到原安装文件夹，替换同名文件，保持原路径不变。如果用 Git 克隆了仓库，直接在仓库里拉取更新即可。
2. 在 `chrome://extensions/` 找到 **Cone Deck for GPT**，点击卡片上的**重新加载**图标。这个按钮只会读取本地文件，不会自动下载更新。
3. 保存草稿，刷新已打开的 ChatGPT 标签页。

如需指定版本，在 [GitHub Releases][releases] 找到对应版本，展开 **Assets**，下载 `cone-deck-gpt.zip`。标为 **Source code** 的文件包含整个仓库的源码。

</details>

## Install in Chrome

1. Download [`cone-deck-gpt.zip`][download] and extract it into its own folder. Keep the folder in place after installation. Chrome reads the extension files from it.
2. Enter `chrome://extensions/` in Chrome's address bar and press **Enter**.
3. Turn on **Developer mode** at the top right, then click **Load unpacked** at the top left.
4. Select the extracted folder that directly contains `manifest.json`. If Chrome reports a missing manifest, open the folder and check for a second folder inside it.
5. Check that **Cone Deck for GPT** appears on the Extensions page. Save any drafts, refresh [ChatGPT](https://chatgpt.com/), and open a conversation with at least one prompt.

Look for a list or a column of dots on the right. Click the button above the dots to open the list. If earlier prompts are missing, click **Load all** at the bottom left.

## Update an existing installation

1. [Download the latest ZIP][download] and extract it. Copy the contents into the folder Chrome already uses, replacing the old files. If you installed from a Git clone, pull the latest changes instead.
2. Open `chrome://extensions/` and click the **Reload** icon on the **Cone Deck for GPT** card.
3. Save any drafts and refresh your open ChatGPT tabs.

Keeping the same folder path preserves your local preferences. **Reload** reads the files on disk and does not download updates.

For a specific version, find it on the [Releases page][releases] and download `cone-deck-gpt.zip` under **Assets**. The **Source code** archives contain the full repository.

[download]: https://github.com/richaizhen/cone-deck-for-gpt/releases/latest/download/cone-deck-gpt.zip
[releases]: https://github.com/richaizhen/cone-deck-for-gpt/releases

## Navigate a conversation

- Click a numbered entry or a dot to jump to a prompt or upload. The active entry follows your reading position.
- Search your prompts, including text beyond the displayed previews. **Enter** jumps to the first result. **Escape** clears the search, then collapses the panel.
- A prompt and its upload have separate jump targets. Consecutive uploads of the same type share one entry. Search for the displayed image, video or attachment label. An image can appear in the list while its preview is still loading. File contents are never opened.
- Use the sidebar button to the right of the search box to collapse the navigator, even while a search is active. The button above the dots reopens the list with your search intact. When space is tight, the panel starts as a rail and folds back after a jump.
- Open the theme menu at the bottom right of the list. Select **Light**, **Match page** or **Dark**. A check mark shows the current choice. **Match page** follows ChatGPT's theme when available and otherwise uses the system preference. The choice affects only the navigator.
- Use the arrow keys to move through theme choices and **Enter** or **Space** to select one. **Escape** dismisses the menu without changing the theme or stopping a history scan.
- The controls use Chrome's interface language independently of the conversation and page language. Simplified Chinese, Traditional Chinese and English are supported. Other languages fall back to English.

## Load a long conversation

The navigator starts with the prompts and uploads that ChatGPT has rendered. Opening a chat never starts a history scan.

1. Expand the navigator and click **Load all** at the bottom left, or tab to the button and press **Enter**.
2. Keep the tab in view. The navigator holds the current paragraph on screen while ChatGPT loads earlier sections and fills gaps between long answers. A temporary indicator below the panel shows how many items have been collected. If the browser cannot hold the current view or ChatGPT replaces the scroll area, the moving messages are temporarily hidden.
3. Once the navigator has returned to your reading position, the conversation becomes interactive again and the list updates, keeping any search text. Click **Stop** or press **Escape** during loading to return early. If the theme menu is open, the first **Escape** closes it. Scrolling or clicking in the conversation stops the scan immediately at its current position. Switching tabs or conversations also cancels the scan.

ChatGPT can remove offscreen messages again. The navigator keeps each collected prompt and upload in memory for the current chat. Selecting an entry can bring its section back into view. If ChatGPT cannot show the target, the navigator tries to return to the previous position.

<details>
<summary>How history loading works and when to retry</summary>

On supported layouts the navigator checks whether the messages already on screen cover the end of the conversation without gaps. It can reuse that section even if ChatGPT later removes it from the page. While ChatGPT loads earlier messages, the navigator checks overlapping sections and gives uploads time to appear. If a long answer expands and pushes a message off screen, the navigator looks for that same message again.

The navigator finishes early only when the sections cover the entire list and their entries, order and positions agree after returning to your reading position. On repeat clicks, it can recognize the previously verified first prompt and recheck every section on the way up. If it finds a gap or cannot verify the layout, it scans up and back down to check for missing prompts and uploads.

If ChatGPT still shows a loading indicator at the top, the navigator waits for more history. During the full scan it can leave and re-enter the loading area twice to retry a stalled batch. A stalled batch times out after about 16 seconds and the overall scan has a 90-second limit. A warning means that earlier messages may still be missing. You can retry once ChatGPT responds.

Keeping the view still does not change how quickly ChatGPT supplies older messages. Very slow or incomplete loads can leave gaps. Assistant replies remain in the conversation and are not included in the list.

</details>

## Privacy

The extension runs on `https://chatgpt.com/*` and `https://chat.openai.com/*`. Its only requested permission is `storage`. It uses `chrome.storage.local` for the theme and collapse preference. The message index stays in memory and resets when you change chats or reload. The extension sends no network requests and contains no analytics.

Version 2 removes the sidebar organizer. It leaves any previously saved organizer data untouched and has no controls for accessing it.

## Development

The Manifest V3 package runs as plain JavaScript and CSS without a build step.

For timing tests, inspect `#cn-panel[data-load-ms]` after a successful scan. This number measures milliseconds from the load handler to restoring the view and updating the list. It excludes browser automation overhead. It clears on the next scan or conversation change and is never stored or sent.

| File | Responsibility |
| --- | --- |
| `content.js` | Locate the active ChatGPT transcript and extract prompts and uploads |
| `panel.js` | Render search results, controls, status and dots |
| `history.js` | Hold the reading view during a requested scan and restore the original position |
| `navigator.js` | Merge rendered windows, track scrolling, handle routes and jump to entries |
| `panel.css` | Style the navigator and the temporary reading view during a scan |
| `tests/navigation.test.cjs` | Exercise the unpacked extension against local fixtures in a temporary Chromium profile |

To run the browser tests with Node.js and Playwright, use the following commands from the project root. Playwright is only needed for testing.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --test tests/navigation.test.cjs
```

See [project status](docs/CURRENT_STATE.md) for verification coverage and remaining checks.

### Publishing a release

Attach the standalone package as `cone-deck-gpt.zip` before marking a release as **Latest**. Keep `manifest.json` at the root of the ZIP. [GitHub's latest release link](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases#linking-to-the-latest-release) uses the exact filename. After publishing, use the download link at the top of this page and confirm the manifest version matches the release tag.

---

Cone Deck is an independent Chrome extension by ConeLab. It has no affiliation with OpenAI.

[MIT license](LICENSE) · [Icon credits](THIRD_PARTY_NOTICES.txt)

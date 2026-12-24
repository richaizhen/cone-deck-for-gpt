# Cone Deck for GPT

Find your own prompts and uploads in the current [ChatGPT](https://chatgpt.com) conversation. Cone Deck is an independent Chrome extension by ConeLab. It has no affiliation with OpenAI.

## Install or update

1. Extract the extension ZIP, or use this repository directly.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select the directory containing `manifest.json`.
4. Save any unsent drafts before refreshing ChatGPT tabs. The navigator appears on the right when a conversation contains a user message.

If you already loaded this project from the same directory, click **Reload** on its extension card, then refresh ChatGPT. This keeps your local preferences. Version 2 removes the sidebar organizer. It leaves any previously saved organizer data untouched and has no controls for accessing it.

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

On supported layouts the navigator checks whether the messages already on screen cover the end of the conversation without gaps. It can reuse that section even if ChatGPT later removes it from the page. While ChatGPT loads earlier messages, the navigator checks overlapping sections and gives uploads time to appear. If a long answer expands and pushes a message off screen, the navigator looks for that same message again.

The navigator finishes early only when the sections cover the entire list and their entries, order and positions agree after returning to your reading position. On repeat clicks, it can recognize the previously verified first prompt and recheck every section on the way up. If it finds a gap or cannot verify the layout, it scans up and back down to check for missing prompts and uploads.

If ChatGPT still shows a loading indicator at the top, the navigator waits for more history. During the full scan it can leave and re-enter the loading area twice to retry a stalled batch. A stalled batch times out after about 16 seconds and the overall scan has a 90-second limit. A warning means that earlier messages may still be missing. You can retry once ChatGPT responds.

Keeping the view still does not change how quickly ChatGPT supplies older messages. Very slow or incomplete loads can leave gaps. Assistant replies remain in the conversation and are not included in the list.

## Privacy

The extension runs on `https://chatgpt.com/*` and `https://chat.openai.com/*`. Its only requested permission is `storage`. It uses `chrome.storage.local` for the theme and collapse preference. The message index stays in memory and resets when you change chats or reload. The extension sends no network requests and contains no analytics.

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

[MIT license](LICENSE) · [Icon credits](THIRD_PARTY_NOTICES.txt)

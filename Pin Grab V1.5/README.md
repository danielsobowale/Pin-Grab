# Pin Grab

A lightweight Chrome extension for copying and downloading full resolution Pinterest images straight from the grid, without opening each pin. Built for collecting design inspiration and turning it into references for AI image prompts.

## Features

- **Hover buttons on every pin:** copy full size, download full size, or select.
- **Copy as sheet:** select up to 9 pins and copy them as one numbered 3x3 image, ready to paste into an AI chat in a single go. The selection then clears, numbering carries on (10, 11...) and used pins fade so you don't pick them twice.
- **Smart names:** sheets and downloads are named from your search, the board, or the words the selected pins' descriptions share (e.g. `Modern Houses 2026-12-08 pins 1-9.png`).
- **One folder:** sheets are saved to `Downloads/Pin Grab/Inspo Packs`, downloads to `Downloads/Pin Grab`. No pile of subfolders.
- **Grab this page:** save the top pins of any search or board in one click (count is adjustable).
- **Copy links:** copy the full size image links of selected pins.
- **Keyboard shortcuts** for everything, plus an on/off switch.
- Tiny and dependency free: plain JavaScript, no build step, no tracking.

## Install

1. Download this repository (Code, then Download ZIP) and unzip it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped folder.
5. Refresh any Pinterest tabs you already have open.

Tip: turn off "Ask where to save each file before downloading" in Chrome's download settings, so saves don't open a dialog each time.

## How to use

Hover a pin and use the buttons in its corner, or these keys:

| Key | Action |
|---|---|
| C | Copy the hovered pin at full size |
| D | Download the hovered pin |
| X | Select or unselect the hovered pin (max 9) |
| L | Copy the hovered pin's full size link |
| O | Open the hovered pin full size in a new tab |
| A | Fill the selection with the next pins you haven't used |
| S | Copy the selection as one numbered sheet |
| G | Grab the top pins on the page |
| Esc | Clear the selection |

The popup has the on/off switch, the grab count, a switch for saving sheets, and a reset button for the sheet numbering.

### Optional: save sheets to an external drive (macOS)

Chrome extensions can only save inside Downloads, so link the sheets folder to your drive once in Terminal (replace `MyDrive` with your drive's name):

```
mkdir -p "/Volumes/MyDrive/Inspo Packs" "$HOME/Downloads/Pin Grab" && ln -s "/Volumes/MyDrive/Inspo Packs" "$HOME/Downloads/Pin Grab/Inspo Packs"
```

If the drive is unplugged, Pin Grab still copies the sheet and shows a warning that it wasn't saved.

## Note

Pin Grab is a personal productivity tool for collecting inspiration. It only works on pages you're already viewing and doesn't scrape in the background. Please respect Pinterest's Terms of Service and the rights of the creators whose images you save, and don't redistribute their work.

## License

MIT, see [LICENSE](LICENSE).

# Playlet Controls

**Keep YouTube on your TV and your laptop clear for work.**

Turn the YouTube tabs you’ve been saving into a queue on your Roku. Start a podcast in one click, line up videos for tonight or shuffle your favourite music while you work.

Playlet Controls runs in **Chrome and Brave**. [Playlet](https://github.com/iBicha/playlet) handles ad-free playback on the TV. Once a video is in the Roku queue, you can close its tab.

[Get started](#get-started) · [Watch the 15-second demo](docs/demo.mp4) · [See the controls](#see-the-controls) · [Mac and iPhone shortcuts](docs/shortcuts.md)

![A 15-second tour of selecting YouTube tabs, playing a podcast, shuffling music, restoring Watch Later and connecting a Roku](docs/demo.gif)

## From YouTube to your TV in one click

<p><img src="docs/buttons.png" alt="The Playlet row on YouTube with Play Now, Add to Queue and Watch Later" width="566"></p>

| On YouTube | What happens |
| --- | --- |
| **Play Now** | Send the video to the TV at your current position. Once Playlet confirms, the browser video pauses. |
| **Add to Queue** | Line it up after the current video. Optionally save it to your YouTube Watch Later at the same time. |
| **Watch Later** | Save it to your signed-in YouTube account, even when the TV is off. |

## Why I built it

I kept leaving YouTube tabs open because I didn’t want to lose a good interview or forget a video I’d found. By the time I sat down to work, my browser was full of things I wanted to watch later.

I wanted to put a podcast on the TV, get back to work and have the rest waiting for me that evening. That’s what Playlet Controls is for.

## Get started

You’ll need a Roku TV or Roku player with [Playlet](https://github.com/iBicha/playlet#installation) installed, and a computer on the same trusted home network. Use desktop Chrome or Brave based on Chromium 120 or newer.

1. **Download the extension.** On this page, choose **Code → Download ZIP**. Extract it somewhere you can leave it.
2. **Load it in your browser.** Open `chrome://extensions` in Chrome or `brave://extensions` in Brave. Turn on **Developer mode** on that browser page. Choose **Load unpacked** and select the **PlayletControls** folder containing `manifest.json`.
3. **Find your Roku address.** On your TV, open **Settings → Network → About** and take note of the IP address. Then open Playlet.
4. **Connect.** Enter the address on the setup page and click **Connect to Playlet**. Allow access to that address when prompted. The extension checks the queue before it saves the connection.
5. **Try a video.** Pin Playlet Controls to your toolbar, open a video at [YouTube](https://www.youtube.com/) and click **Play Now**.

The basic setup uses Playlet directly. Leave **Advanced remote controls** off for queueing, Watch Later and music. There is no Roku developer installation, computer helper or iCloud account required for these features.

## See the controls

| Choose what to watch | Take control from your desk |
| --- | --- |
| <img src="docs/tabs.png" width="380" alt="Open tabs with three of four videos selected and automatic tab closing off"> | <img src="docs/queue.png" width="380" alt="An example podcast playing at 1.5× with two videos waiting on the Roku"> |
| **Clear a busy browser.** Select videos under **Open tabs** and send them in tab order. Closing stays off until you choose it. | **Keep listening.** See what’s playing and what’s next. Advanced controls add pause, skip, queue editing and playback speeds up to 2×. |

| Music while you work | Come back to saved videos |
| --- | --- |
| <img src="docs/shuffle.png" width="380" alt="Shuffle My Music with an empty Up next list"> | <img src="docs/restore.png" width="380" alt="Selecting two saved videos for restoration from Watch Later"> |
| **Shuffle My Music** picks from your YouTube Replay Mix. It skips tracks already in the queue. If videos are waiting, the music goes after them. Otherwise it starts now. | **Watch Later → Restore queue** lets you choose saved videos after a restart. Review the titles first. YouTube may not know what you finished on the TV. |

The screenshots and demo use the extension’s interface with fictional videos and an example Roku. Some screens show optional controls.

<details>
<summary><strong>Connection screen and changing your Roku</strong></summary>

<p><img src="docs/setup.png" width="420" alt="First-run setup showing the Roku address field and optional music and remote controls"></p>

Open **Settings → Set up Roku** to change the address, add Replay Mix or forget the device. One Roku is selected at a time. Changing the device or advanced mode clears temporary transfers, the TV link and device-specific preferences. Check your settings afterwards.

</details>

## Make it yours

- **Save everything you queue.** Turn on **Settings → Also save queued videos to YouTube Watch Later**. Music shuffle stays separate. Saving needs a signed-in YouTube account with English controls.
- **Close tabs after transfer.** Select the extra checkbox under **Open tabs**. A tab closes only after both destinations confirm and safety checks pass. Use **Undo tab close** within five minutes to reopen URLs. Page state and unsent text may not be recoverable.
- **Add your music.** Open your Replay Mix playlist in YouTube Music, copy its playlist link and paste it under **Set up Roku → Shuffle My Music**. Choose 3, 5, 10, 20 or 30 tracks. YouTube chooses the mix and it may include Shorts or non-music clips.
- **Use keyboard shortcuts.** On an active YouTube video, use **Alt + Shift** on Windows or Linux, or **Control + Shift** on macOS, with **P** to play, **Q** to queue or **L** to save. Browser shortcut assignments may vary.

## Compatibility and privacy

- **Chrome and Brave share one extension.** This is an unpacked release. The interface was previewed in Brave with simulated data. Tests simulate multiple addresses, channel IDs, permissions and restarts. A live Chrome installation and other households’ Roku hardware have not been verified.
- **The Roku queue is temporary.** Watch Later recovery uses your saved playlist. It cannot reconstruct the exact order of a lost queue or guarantee progress on the TV. Bulk saving may briefly bring selected YouTube tabs to the front.
- **Advanced remote controls are experimental and off by default.** They rely on Roku’s External Control Protocol. [Roku’s documentation](https://developer.roku.com/dev/docs/external-control-api) restricts commands from third-party platforms. Leave this option off unless your use is permitted. The regular Playlet queue works independently. See [compatibility and limitations](docs/usage.md).
- **Your address stays in your browser.** The extension requests access to YouTube and, on connection, the single private IPv4 address you enter. Playlet receives video details over your local network. Watch Later uses YouTube’s own controls. No extension-operated server or analytics.
- **Optional Apple integration.** A separate Mac helper supports reconnection and an optional list of YouTube video IDs in iCloud Drive. It is never installed by loading the extension. [Read the setup and privacy notes](docs/shortcuts.md).

[Help and testing](docs/usage.md) · [Playlet project](https://github.com/iBicha/playlet)

An independent companion for Playlet. This project is unaffiliated with Playlet, Roku, YouTube, Google or Brave.

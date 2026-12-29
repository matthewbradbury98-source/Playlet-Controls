# Using Playlet Controls

## Everyday use

Keep Playlet open and the TV and computer on the same trusted network. Playlet reads the queue locally on port 8888. The browser sends the video ID, title and available channel information. It can also send playback position and duration. Playlet streams the video. The extension does not download media.

- **No connection** — Check the IP under **Settings → Network → About** on the Roku and enter it again under **Settings → Set up Roku**. Use the address alone. Do not include a port or URL. Guest Wi-Fi may isolate devices. Never expose the Roku to the public internet.
- **No buttons** — Reload the YouTube tab after installing. Check site access to www.youtube.com. The extension works on desktop video pages and supported thumbnails. Changes to YouTube’s layout may temporarily affect buttons or saves.
- **Queue worked but save failed** — Check the signed-in account and English Watch Later controls. Playback and saving have separate confirmations. Refresh the queue before retrying. Pinned, grouped, playing and changed tabs stay open during optional tab cleanup.
- **No tracks** — Use a playlist URL from your own Replay Mix, with a list parameter. Open the playlist and check it is available on www.youtube.com. A channel page or a link to a single video will not work.
- **Restarted the TV** — Use **Watch Later → Restore queue**. Select up to 30 videos in playlist order. Restoration skips unavailable entries, videos marked finished by YouTube and videos still in the queue. If the TV is idle the first video starts. Otherwise the selection goes after your existing queue.

## Advanced remote controls

The default mode uses Playlet’s queue directly. [Roku’s published ECP restrictions](https://developer.roku.com/dev/docs/external-control-api) apply to third-party platforms. The optional mode is for environments where use is permitted. It needs a recognised Playlet channel, access to port 8060 and compatible media information. If setup cannot identify the active channel, keep advanced controls off. The extension does not change the Roku’s settings or replace a channel.

On compatible setups the remote can launch Playlet from Home. It refuses to switch away from other apps. Queue editing and skipping rebuild the waiting list, which may briefly interrupt playback and remove played entries. Avoid simultaneous edits from other remotes.

For speed, use **Settings → Use a temporary TV code instead**. Enter only the code shown in **Playlet → Remote → Link with TV code**. A Google sign-in code is never needed. The link uses YouTube’s TV service and can expire. The [optional Mac companion](shortcuts.md) can reconnect a remembered device. To remove the pairing, choose **Unlink**.

Start a recorded video and choose 1×, 1.25×, 1.5×, 1.75× or 2×. Keep the panel open during measurement. Timing checks use playback progress. They cannot confirm audio sync. Live streams are excluded. A speed change may briefly pause Playlet or reset Up next. The extension checks for a dropped list and can offer recovery for five minutes while the same video is still playing.

Automatic removal of completed Watch Later saves is off by default. It only tracks newly confirmed auto-saves, checks the signed-in profile and requires a positive playback signal. Older and uncertain saves remain. The browser must stay open. Default speed and automatic cleanup rely on player information.

## Data and permissions

| Access | Purpose |
| --- | --- |
| YouTube site access and scripting | Show buttons, identify video tabs, use YouTube’s playlist controls and read the configured Replay Mix. |
| Active tab | Support shortcuts and controls on the selected page. |
| Optional HTTP host | Allow one chosen local Roku. Chromium requires a host pattern for addresses discovered at runtime. The setup form asks for the entered address only. |
| Local and session storage | Keep device settings and preferences locally. Keep transient pairing data, transfer status, profile checks and undo information in session storage. |
| Alarms | Expire temporary information and run enabled features while the browser is open. |
| Native messaging | Invoke the optional Mac companion when requested. No helper is bundled inside the extension folder. |

Local HTTP is unencrypted. Use this on a network you trust. Forgetting the Roku removes its connection and requests removal of its host permission. Removing the extension leaves your YouTube playlist, any separately installed helper and any exported song list alone.

## Offline tests

From the repository root with Node 22 or newer and Perl 5 with its core modules, run

```sh
node --test tests/*.cjs
perl tests/sync.t
```

Tests use simulated responses and synthetic data. They do not contact a real TV, change playlists, close real tabs or write to iCloud. To reproduce the visual fixtures, run `node tools/preview.cjs` and open `out/preview.html`. The preview uses local scripts and simulated data. It can export six PNGs together as JSON data URLs.

For a live check, use your own test video. Confirm Play Now and Add to Queue independently before enabling optional account or tab changes. Verify one Watch Later save manually. Never post TV codes, private playlist links or identifying screenshots in bug reports.

# Optional Mac and iPhone shortcuts

For ordinary casting, queueing and shuffling inside the browser, skip this guide. Nothing here is installed automatically.

## Put your mix on the phone

1. In the browser, configure your YouTube Replay Mix under **Settings → Set up Roku → Shuffle My Music**.
2. Use **Settings → Export IDs**. Place the exported **Playlet-Music.txt** in **iCloud Drive → Shortcuts**. This file contains a YouTube video ID per line. Anyone with the list can identify the videos. Only share it with devices you trust.
3. Create a personal shortcut in Apple Shortcuts using the steps below. These are instructions for your own device. No signed shortcut or account-specific configuration is included.

### Shuffle My Music

Build the actions once in Shortcuts. Replace the address placeholder with your Roku’s private address. The play action starts a song immediately, so use it when it is fine to interrupt playback.

1. **Get File from Folder** with the Shortcuts folder and path `Playlet-Music.txt`. Get text from that file. **Match Text** with `(?m)^[A-Za-z0-9_-]{11}$`.
2. **Get Contents of URL** using GET on `http://ROKU_IP:8888/api/queue`. Get text from the result. Keep that text in a variable.
3. **Repeat with Each** matched ID. If the queue text does not contain the repeat item, output the ID with **Text**. Otherwise use **Nothing**. From Repeat Results, use **Filter Files** or a list shuffle action available on your OS to randomise the results and limit the selection to ten.
4. Start a counter at zero. Repeat over the shuffled selection. Keep each ID in a variable. Fetch the queue again and skip the ID if present. When the counter is zero use `/api/queue/play`, then use `/api/queue` for subsequent tracks. Send a POST to that path on the same Playlet server. Set the header `X-Playlet` to `1` and use the JSON body fields `type` set to `video` and `videoId` set to the ID variable. Increment the counter after success.
5. Save the shortcut, test it on your network and choose **Add to Home Screen** on iPhone. You can also add it to your Mac Dock or use the Shortcuts app.

The phone uses its last synced list. It needs to reach the Roku directly. The browser does not need to stay open for manual shuffle. Action names differ by OS release. This recipe has not been run on every version of Shortcuts.

## Optional Mac companion

The companion supports automatic reconnection in permitted advanced environments and optional updates of the song list. It uses macOS Perl and your own local configuration. Inspect [the installer](../mac/install.pl) and [the companion](../mac/companion.pl) first.

1. Find the extension ID on the extensions page of the browser you use. It is 32 lowercase letters. Use the ID of your own unpacked Playlet Controls extension.
2. From the extracted repository, run the following as your own Mac account, replacing the two placeholders. Use the same Roku address as in setup.

```sh
/usr/bin/perl mac/install.pl EXTENSION_ID ROKU_IP
```

The installer creates a helper and two per-user registrations for Chrome and Brave’s host lookup locations. The registrations accept just that extension ID. A different installation path can change the ID. The helper only accepts discovery requests for the configured address. It never listens for connections. For automatic speed pairing choose **Settings → Remember this Roku** if advanced controls are available.

### Automatic song list updates

For automatic exports, first create the song list with **Export IDs** and make the following Mac shortcut with the unique name **Playlet Controls Song List**. The helper runs that named shortcut. Keep only one shortcut with this name.

1. Receive a file as Shortcut Input. Stop if it is missing. Get the input as text.
2. **Match Text** using the expression below. If it matches, name the input text **Playlet-Music.txt** and save it to **iCloud Drive → Shortcuts** with **Ask Where to Save** off and **Overwrite If File Exists** on. Always use that exact destination. The shortcut replaces the list, including any manual additions.

```text
\A[A-Za-z0-9_-]{11}(?:\n[A-Za-z0-9_-]{11}){2,149}\z
```

3. Outside the condition, read **Playlet-Music.txt** from the same Shortcuts folder, get its text and use **Stop and Output** with this text. The helper sends the word `Read` for read-only checks. That word does not match the pattern.
4. Install the companion using the same command with **--sync** appended. Choose this at installation time. An existing installation is never overwritten.
5. Turn on **Auto-update Mac and iPhone shortcuts** in the extension and check **Sync now**. While the browser is open it checks about every six hours and when you shuffle inside the browser. Overdue checks retry hourly. Turning updates off keeps the last list.

The helper rejects unexpected contents, duplicate or malformed new IDs and a new list less than half the previous size. It verifies the saved file after writing. The helper uses temporary local text files and does not export account credentials, audio or videos. Keep the shortcut and shared file private. The optional shortcuts require individual setup and are separate from the browser tests.

## Removal or a different device

Turn off automatic music updates and unlink the TV first. To remove only this public companion, remove the following three files under your own home folder. Leave unrelated files and folders alone.

- `~/Library/Application Support/Playlet Controls/companion`
- `~/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts/org.playletcontrols.companion.json`
- `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/org.playletcontrols.companion.json`

If you change the Roku address or extension ID, repeat installation after removal. The Apple shortcuts and song list are independent and remain in your account.

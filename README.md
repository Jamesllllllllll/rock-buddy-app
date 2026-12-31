<a name="readme-top"></a>

[![Build](https://github.com/tnt-coders/rock-buddy-app/actions/workflows/build.yml/badge.svg)](https://github.com/tnt-coders/rock-buddy-app/actions/workflows/build.yml)

# RS Leaderboards

Compare your Rocksmith 2014 scores on official songs and custom charts at [RS Leaderboards](https://rsleaderboards.com/).

[Download for Windows](https://github.com/tnt-coders/rock-buddy-app/releases/latest) · [Browse all releases and betas](https://github.com/tnt-coders/rock-buddy-app/releases) · [Report a bug or request a feature](https://github.com/tnt-coders/rock-buddy-app/issues)

## Getting started

1. Download and run the Windows installer (`.exe`) under **Assets** on the release page.
2. Sign in with your existing account or choose **Sign Up**. For a new account, follow the prompts to verify your email.
3. Check **Config** if you need to choose a Steam profile or Rocksmith profile. The 1.12 beta can find your local save automatically.
4. Open **Sniffer** before starting a song in Rocksmith. It shows the leaderboard for the selected arrangement.

## Score verification

**RSMods is optional.** The desktop app uses the included RockSniffer reader to track each Learn a Song run. Play the whole arrangement at full speed and full difficulty. Speed changes and repeated pauses can prevent verification. You can miss notes and still get a verified score.

To submit scores, leave **Lurk Mode** off. Choosing **Use External RockSniffer** turns it on. Importing a score from your save file does not verify it.

## Weekly challenge

You can nominate two songs each week. The limit resets Mondays at midnight Eastern. In **Weekly → Nominations**, paste an Ignition link or enter its numeric chart ID to preview the song. Check the charter, version and paths, then choose **Confirm nomination** to add it to the community list. You can upvote multiple songs or remove your upvotes. The three finalists are drawn at random, with one extra chance per upvote. Choose one song under **Vote**. Change your vote any time before the countdown ends.

A nomination needs Lead, Rhythm and Bass. **Awaiting match** means RS Leaderboards still needs to identify the exact chart before it can enter the draw. Use the flag beside a song to report a broken download, a missing path or an incorrect chart. Pasting a deactivated link shows the public reason. A previous winner links to its weekly standings.

Play the listed chart in Learn a Song on standard Lead, Rhythm or Bass. Alternate and bonus arrangements are excluded. Submit a new verified run each week. Your best run on each path counts even below your lifetime record. Play and vote through Sunday. Both close at 12:00 a.m. Eastern on Monday, when the next challenge and ballot open together. Check **Weekly → Results** for standings and **Profile** for participation and podium badges.

## Streaming with OBS Studio

### Custom overlay on one PC

The local source starts automatically when you sign in. It shares only the overlay.

1. Open **OBS Overlay**. Choose a preset or adjust the colours, opacity, text size and columns. Use **Transparent** for a clear background without chroma or luma keying.
2. Choose **Copy URL**. In OBS, add or edit a **Browser** source, uncheck **Local file** and paste the address into **URL**. Use the preview dimensions as a starting point.
3. Keep RS Leaderboards running and signed in. You can minimize it or use another tab. Changes appear automatically. Sample data stays in the preview. The source goes blank when there is no song or you sign out.

Each account has its own URL that works only on this PC. If OBS opened before you signed in and the source stays blank during a song, refresh the Browser source in OBS. **Use Sniffer columns** copies your current column settings. Further edits affect only the overlay.

### Streaming from a second PC

Under **Config → Addons**, enable overlay sharing and set the host to your gaming PC’s local network IP address. Only use this option on a trusted network. Anyone who can reach the configured address can view the overlay.

Choose **Open Addons Folder** and copy the `rock-buddy` folder to your streaming PC. In its `config.js`, set `addonsHost` and `addonsPort` to match the gaming PC’s settings. In OBS, add a **Browser** source, check **Local file** and select the copied `capture/capture.html`.

Existing addon sources now show the customized overlay. Replace any OBS **Window Capture** of the app with the Browser source above.

## Contact

TNTMusicStudios - tntmusicstudios2018@gmail.com

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Desktop development

See [desktop release preparation](docs/desktop-release.md) for the next public
version, manual installer builds, imported-data testing, automatic updates, and
PayPal sandbox support. Read [AGENTS.md](AGENTS.md) for local setup.

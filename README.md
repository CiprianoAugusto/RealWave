# RealWave

**If you hate the way every music streaming service recommends songs, you’re in good company.**

Followed a jazz artist years ago and spent this month playing K-pop? Your next recommendations should reflect that change. RealWave gives you a separate discovery mix inside Spotify Desktop, shows you why artists match, and lets you steer what comes next.

RealWave is free to download. It’s an independent project built with [Spicetify](https://spicetify.app/). It uses Spotify for playback and leaves Spotify’s own recommendation system unchanged. You can **connect ChatGPT to improve music research and review recommendations**.

## Download RealWave 0.19.0

| Computer | Installer | Installation |
| --- | --- | --- |
| Mac with an Intel processor | [Mac Intel DMG](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.19.0/RealWave-Mac-Intel-0.19.0.dmg) | Drag RealWave into Applications. |
| Mac with an Apple chip | [Apple Silicon DMG](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.19.0/RealWave-Mac-Apple-Silicon-0.19.0.dmg) | Drag RealWave into Applications. |
| Windows x64 | [Windows Setup EXE](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.19.0/RealWave-Setup-0.19.0.exe) | Run Setup to install RealWave for your account and add it to the Start menu. |

On a Mac, check **Apple menu → About This Mac**. The Mac app has a local ad hoc signature and no Apple notarization. The Windows installer is unsigned. Your system may warn you or block the launch. Download only from this repository and check the SHA-256 digest on the release page.

## Get started

1. Install [Spotify Desktop](https://www.spotify.com/download/other/), sign in, then quit Spotify completely. Windows requires the direct Spotify installer. The Microsoft Store edition is unsupported.
2. Install RealWave for your computer using the table above. If upgrading from a running portable version, restart your computer before opening the new app.
3. Open **RealWave** from Applications or the Start menu. The first launch downloads a private Node.js runtime and verifies it. Review the Spotify version and choose **Install and open**. RealWave verifies its Spicetify download, prepares the interface in a separate folder and preserves the original Spotify interface. The first sync can take a while.
4. Press **Option + Shift + W** on Mac or **Alt + Shift + W** on Windows to switch between RealWave and Spotify. Reopen RealWave after restarting your computer. Use **Repair installation** if a Spotify update replaces the interface.

In the manager or **Settings → Language**, choose **Automatic**, **English** or **Português (Brasil)**. Automatic uses the Spotify client locale inside Spotify and the system language in the manager. Portuguese locales use Portuguese, all others use English. Reopen the other window to pick up changes.

## How recommendations work

RealWave builds an individual profile from followed artists, liked tracks, saved albums, playlists you own and plays it observes. Likes can start a mix even if you follow nobody. It divides shared listening time across credited artists, limits repeated loops and gives recent plays more weight. Frequent listening across different tracks and days can outweigh older follows.

RealWave compares artist metadata, learns which styles frequently appear together and uses artist similarity links. It filters known artists and previous plays from the discovery mix when it has that information. Hover over a recommended artist to see a matching artist or a curator’s explanation when available. Genre families organize the music map. They do not define a fixed list of styles you must like.

- **Discover** shows a personal mix, releases and artists to revisit. The automatic mix balances the styles supported by your data. In Settings, choose up to five subgenres and five reference artists. Together they guide at most 60% of a personal selection. With both controls active the target is roughly 30% each. A single control can use the full 60%. Slider percentages divide the subgenre share only. With neither control set, the entire mix is automatic.
- **Automatic picks** use your listening, library and follows. RealWave looks for other styles you enjoy before filling gaps with familiar styles. In a set of 12, up to seven picks follow your settings and at least five use your profile. The same style can appear in both groups. Global Radar keeps its separate weekly schedule.
- **Feedback** stays local. Over a rolling 90 days, RealWave compares suggestions with subsequent plays of at least 30 seconds, follows and Listen Later saves within 21 days. Recent saves also help it spot emerging interests. Repeated actions have limited influence. Ignoring a pick does not count as a dislike.
- **Expanded player** shows the current playlist and its tracks during playlist playback. The artwork, lyrics and credits still belong to the playing song. Album playback keeps the album track list.
- **Show live albums** controls live releases in browsing and recommendations. The filter uses catalog labels, titles and track information when available. You can still play a live track from a playlist.
- **Music map** connects artists and styles in your library.
- **Listen Later** lets you save music, set weekly goals and track your progress.
- **Recommendation history** keeps earlier suggestions available.

Results depend on available metadata, verified Spotify matches and your library. RealWave starts observing playback when you use it. It cannot reconstruct your full Spotify history. It works primarily with artist and catalog information, without analyzing audio or training a private AI model.

## What ChatGPT adds

Open **Settings → Your music curator → Continue with ChatGPT**, sign in through your browser and enable background curation. Enable web research for source checks. Connect separately on each computer. Model availability and usage limits depend on your account.

| Connection | What works |
| --- | --- |
| Without ChatGPT | Library sync, the local discovery mix, artist map, listening history, weekly goals, catalog-based releases and basic playlist matching when suitable tracks exist. The local engine still needs internet access for Spotify and metadata services. |
| ChatGPT with background curation | New written listening profiles, AI review and reordering of eligible candidates, reasons for picks, weekly listening notes and playlist interpretation. Local suggestions remain available while a review runs. |
| ChatGPT with web research | New Global Radar research, cited artist and album studies, editorial and award checks, researched release anniversaries and evidence checks for custom playlist instructions. |

**Without AI, some sections can be empty or show only previously saved results.** Custom playlist instructions need an independent review with supporting sources. Basic matching cannot verify those instructions. The local calendar can still show known anniversaries. Global Radar covers music beyond your personal preferences.

For several reviewed sections the ranking combines 70% local order and 30% curator order before exposure penalties and style balancing. These percentages describe ranking, not listening time. The app rejects IDs outside the supplied candidate list for those reviews. Separate research can suggest additional albums for catalog verification.

## Suggestion schedule and AI pause

In Settings, choose **1, 3, 4, 5 or 7 days**. The interval runs from the start of your personal edition. Personal sections renew together, including the discovery mix, artists to revisit, new releases, highlights, albums to hear at least once, listening suggestions, anniversary picks and playlist suggestions. Changing the interval recomputes the deadline. An overdue edition refreshes when the local service runs again. Weekly listening goals keep their own progress.

The engine prioritizes eligible albums you did not see last time. Some picks can return if the verified catalog is small. **Global Radar** has a separate schedule, starting each Monday in local time. It can retain the last verified edition if fresh evidence is unavailable.

**Pause AI** stops ChatGPT generation and research. Library sync, listening history, metadata lookups, the music map, local ranking, search and playback keep working. You can still manage your ChatGPT connection, choose a model and use **Reload models**. Use **Resume AI** to restart reviews. Earlier research remains available.

## Spotify compatibility

Spotify updates can change internal interfaces for search, playback, queues and audio settings. These are reference points from previous compatibility checks, not a guarantee for every build.

| Spotify Desktop | Compatibility notes |
| --- | --- |
| 1.2.66.447 on Intel Mac with macOS 11 | Previous isolated installation, relaunch and restore checks used Spicetify 2.40.11. Keep your working setup on this legacy system. |
| 1.3.9 | Reference for [Spicetify 2.46.7](https://github.com/spicetify/cli/releases/tag/v2.46.7) on newer systems. |
| 1.3.14.3042 | Previous interface assembly checks used files for all three targets. Native playback still needs verification on each platform. |

Check [Spotify’s system requirements](https://support.spotify.com/us/article/supported-devices-for-spotify/). Uptodown has third-party version archives for [Mac](https://spotify.en.uptodown.com/mac/versions) and [Windows](https://spotify.en.uptodown.com/windows/versions). Prefer a supported official build when it works. Older releases may lack security fixes.

## Your data

The local service listens on `127.0.0.1`. Library records, preferences, artwork, listening history and connection data stay in the local data directory, with additional cache in Spotify’s IndexedDB.

- macOS uses `~/Library/Application Support/RealWave/Data`.
- Windows uses `%LOCALAPPDATA%\RealWave\Data`.

RealWave queries Spotify, MusicBrainz, ListenBrainz and TheAudioDB using relevant music names and identifiers. Enabling ChatGPT can send music preferences, listening summaries, artist and track details, playlist names, descriptions, instructions and candidates to ChatGPT. Web research may send search terms to external sources. Keep your installed files, connection data and library exports private. Share the clean [release downloads](https://github.com/CiprianoAugusto/RealWave/releases).

## Repair, updates and removal

Open RealWave to check Spotify compatibility, look for updates or repair the integration. A warning means a version needs additional validation. The installer checks a separate copy before changing Spotify. A missing client, an incompatible version or a failed validation can prevent activation.

**Report a problem** opens a GitHub issue draft after confirmation. The draft includes technical versions, installation state and a diagnostic code. You can review the text and add steps before publishing. Do not include personal data or credentials in screenshots.

Quit Spotify and choose **Restore Spotify** to return to the original interface. This requires a saved original for that exact Spotify version. **Uninstall RealWave** also stops the service and moves the installed application to the system trash. Your local library, settings and support files remain on the computer.

## Development

Use Node.js 22 with built-in SQLite. Launchers pin Node.js 22.24.0. Build all three installers on macOS with Python 3, zsh, Apple command line tools and Go 1.24 or later.

```sh
npm test
npm run build
npm run dist
```

The distribution builder uses an empty seed and connection. It creates two DMGs and a Windows EXE in `dist/`. They contain no user profiles, credentials or preinstalled runtimes. Choose a fresh output directory with `python3 installer/package.py --output PATH`. To build the portable archives instead, add `--zip`. The tests use isolated databases and simulated playback. Native Windows and Apple Silicon playback still need device testing.

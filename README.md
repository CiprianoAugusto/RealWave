# RealWave

**If you hate the way every music streaming service recommends songs, you’re in good company.**

Followed a jazz artist years ago and spent this month playing K-pop? Your next recommendations should reflect that change. RealWave gives you a separate discovery mix inside Spotify Desktop, shows you why artists match, and lets you steer what comes next.

RealWave is free to download. It’s an independent project built with [Spicetify](https://spicetify.app/). It uses Spotify for playback and leaves Spotify’s own recommendation system unchanged. You can **connect ChatGPT to improve music research and review recommendations**.

## Download RealWave 0.17.1

| Computer | Download | Open after extracting |
| --- | --- | --- |
| Mac with an Intel processor | [Mac Intel](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.17.1/RealWave-Mac-Intel-0.17.1.zip) | `Start RealWave.command` |
| Mac with an Apple chip | [Mac Apple Silicon](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.17.1/RealWave-Mac-Apple-Silicon-0.17.1.zip) | `Start RealWave.command` |
| Windows x64 | [Windows x64](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.17.1/RealWave-Windows-x64-0.17.1.zip) | `Start RealWave.cmd` |

On a Mac, check **Apple menu → About This Mac**. On Windows, use Spotify’s direct desktop installer. The Microsoft Store edition is unsupported.

## Get started

1. Install [Spotify Desktop](https://www.spotify.com/download/other/), sign in and quit the app completely.
2. Download and extract the entire RealWave folder for your computer. Keep the files together. If upgrading from an earlier release, restart your computer first so the previous background service stops.
3. Open the launcher in the table while online. It downloads and verifies pinned Node.js and Spicetify packages, prepares RealWave, starts the local service and opens Spotify. The first library scan starts automatically. Metadata may arrive gradually.
4. Use **Option + Shift + W** on Mac or **Alt + Shift + W** on Windows to switch between RealWave and Spotify. Run the same launcher after a restart or a Spotify update.

The interface follows the client language. Portuguese users get Portuguese. Other languages default to English. The local service follows the system locale. The launchers are unsigned scripts. On macOS, Terminal may need permission under **Privacy & Security → App Management**. The installer saves the original Spotify interface before activating RealWave.

## How recommendations work

RealWave builds an individual profile from followed artists, liked tracks, saved albums, playlists you own and plays it observes. Likes can start a mix even if you follow nobody. It divides shared listening time across credited artists, limits repeated loops and gives recent plays more weight. Frequent listening across different tracks and days can outweigh older follows.

RealWave compares artist metadata, learns which styles frequently appear together and uses artist similarity links. It filters known artists and previous plays from the discovery mix when it has that information. Hover over a recommended artist to see a matching artist or a curator’s explanation when available. Genre families organize the music map. They do not define a fixed list of styles you must like.

- **Discover** shows a personal mix, releases and artists to revisit. The automatic mix balances the styles supported by your data. Set up to five subgenre weights or artist references in Settings. Return to automatic mode whenever you want.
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

## Pause background updates

In Settings, pause automatic library sync, artist research and AI curation. You can keep searching Spotify, opening discographies, playing music and managing ChatGPT. Followed artists appear in search even if Spotify takes a while to respond.

In the ChatGPT panel, choose a model and save your preferences. **Reload models** requests the list again. If the request fails, RealWave keeps showing your saved selection.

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

## Restore Spotify

Quit Spotify. Run the matching command from the extracted folder. Restoration requires the original interface backup for the same Spotify version. RealWave keeps your local data.

**macOS Terminal**

```sh
"./Start RealWave.command" --restore
```

**Windows Command Prompt**

```bat
"Start RealWave.cmd" --restore
```

## Development

Use Node.js 22 with built-in SQLite. The launchers pin Node.js 22.24.0. Packaging also uses Python 3 and zsh on macOS.

```sh
npm test
npm run build
npm run dist
```

The tests use isolated databases and simulated playback. The distribution builder uses an empty seed and connection, verifies the archives and writes three ZIP files to `dist/`. They contain no personal profiles or preinstalled runtimes.

[Report an issue](https://github.com/CiprianoAugusto/RealWave/issues/new) with your operating system, processor, Spotify version and steps to reproduce it. Remove personal data and credentials from screenshots.

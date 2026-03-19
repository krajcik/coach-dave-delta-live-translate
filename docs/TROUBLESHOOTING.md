# Troubleshooting

## The app becomes slow

This usually means translation work is blocking the Electron main process. The bridge in this repository is designed to avoid that by using an asynchronous queue. If the app still feels slow:

- check the log file in `%APPDATA%\Coach Dave Delta\live-translate\bridge.log`
- confirm you are using the latest bridge from this repository
- reduce `CDD_TRANSLATE_BATCH_SIZE`

## Text stays in English

Possible reasons:

- the text has not been translated yet
- the string is already cached as unchanged
- the string does not match the URL filter
- Codex CLI is unavailable or failing

Check:

- `codex --version`
- the bridge log
- the translation cache file for your target language

## Install script cannot find the app

The script searches `%LOCALAPPDATA%\CoachDaveDelta\app-*`. If your installation path is different, update the detection logic in [`install.ps1`](/C:/Users/crab/coach-dave-delta-live-translate/scripts/install.ps1).

## Uninstall does not restore the original app

Make sure the app is closed before uninstalling. The uninstall script restores the backup `.asar` file and removes the extracted `resources\app` folder.

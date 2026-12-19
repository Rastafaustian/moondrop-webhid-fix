# Moondrop GM01 Pro WebHID compatibility fix

A small Chromium extension that fixes the Moondrop GM01 Pro's web configuration page
(`https://hub.moondroplab.com/` / `https://hub.moondroplab.tech/`) for dongle/firmware
variants that expose their HID control interface as unnumbered reports.

The code uses only standard WebHID APIs and has no OS-specific logic, so it is intended to
work in Chromium-based browsers on Linux, macOS, and Windows. It was developed and tested on
Linux with Brave and a GM01 Pro dongle whose headset firmware reports `1.5.3`. Windows,
macOS, and other Chromium browsers are untested.

## What it fixes

The Moondrop GM01 Pro 2.4 GHz dongle (`35d8:0133`) normally exposes a 64-byte HID control
report beginning with the protocol/report byte `0x4B`. On some dongle/firmware variants the
HID report descriptor declares **no numbered reports**, so the report is unnumbered and
`0x4B` is only the first payload byte.

The Moondrop web app expects a numbered HID report with report ID `0x4B`, so it calls
`HIDDevice.sendReport(0x4B, ...)`. WebHID does not allow a nonzero report ID on an
unnumbered HID interface, and incoming unnumbered responses arrive with `reportId === 0` and
the `0x4B` byte still in the data. The app therefore reports that the headphones are not
responding even though the dongle is connected and answers raw HID queries.

The extension:

1. Patches `navigator.hid.requestDevice()` / `getDevices()` to select the dongle's control
   interface (`usagePage 0xff02`, `usage 0x0002`) instead of the adjacent consumer/media-key
   HID interface, which has the same vendor/product ID and name.
2. Translates `sendReport(0x4B, payload)` into an unnumbered 64-byte report with `0x4B` as
   the first byte.
3. Translates incoming unnumbered 64-byte reports back to report ID `0x4B` with the header
   byte stripped, matching the app's expected framing.

Only pages on the Moondrop Hub domains are affected, and only devices with USB ID
`35d8:0133`. The translation steps are skipped automatically if the device's descriptor
already has a numbered report `0x4B`.

## Scope and related reports

This is not a Brave-specific bug, and it is not Linux-specific:

- Chromium-based browsers share the WebHID implementation. A macOS user reported the same
  authorization-stage failure in **both Chrome and Edge** with the GM01 Pro dongle working
  for audio: [r/MoondropLab — "New Moondrop GM01 Pro Headphones. Can't use the web app"](https://www.reddit.com/r/MoondropLab/comments/1ylzy6h/new_moondrop_gm01_pro_headphones_cant_use_the_web/).
  That user updated the headset firmware from `1.4.9` to `1.5.8` via the phone app, but the
  web app still did not work.
- A [Pragmatic Audio review](https://www.pragmaticaudio.com/reviews/2026/09/moondrop-gm01-pro)
  also reported that the browser could reach the GM01 Pro on the Gaming PEQ site but the
  connection did not complete reliably.
- GM01 Pro dongles do not all enumerate identically. Other users' dumps show numbered
  report `0x4B` on a consumer or vendor collection on a different interface:
  - [Sapd/HeadsetControl#647](https://github.com/Sapd/HeadsetControl/issues/647)
  - [qu1ncky/BatteryTray#51](https://github.com/qu1ncky/BatteryTray/issues/51)
  - [krisgfx9/Wireless-Device-Battery-Monitor#3610](https://github.com/krisgfx9/Wireless-Device-Battery-Monitor/issues/3610)

  The extension targets the unnumbered variant; units that already expose numbered report
  `0x4B` may work without it and may not need its picker filter.
- Firefox and Safari do not implement WebHID at all, so the Moondrop Hub cannot work in
  those browsers regardless of this extension. See webcompat reports
  [#216251](https://github.com/webcompat/web-bugs/issues/216251) and
  [#218390](https://github.com/webcompat/web-bugs/issues/218390).
- On Linux there is a separate permission requirement (below): `/dev/hidraw*` is root-only
  by default, and this applies to every browser, not just Brave.

## Firmware notes

- **Headset firmware** is reported by the `0x0C` query. The tested unit reported `1.5.3`.
  Moondrop's public OTA list includes `1.4.9`, `1.5.0`, `1.5.1`, `1.5.3`, and `1.5.8`.
  Headset updates are done through the Moondrop Link phone app over **Bluetooth**, not the
  dongle; Moondrop's `1.5.1` release note explicitly says to connect via Bluetooth in the
  app. Updating the headset does not appear to fix this WebHID issue.
- **Dongle firmware** is not officially user-updatable for the GM01 Pro at the time of
  writing. Moondrop's product metadata reports `isDongleUpgradable: false` and
  `dongleUpgradeTypes: []`, the dongle OTA list is empty, the web hub exposes no upgrade
  view for this product, and the tested dongle does not respond to the `0x0D` dongle
  firmware version query. There is no official public dongle firmware image or PC updater.
  Do not flash firmware intended for another product.

## Requirements

- A Chromium-based browser with WebHID support: Brave, Chrome, Chromium, or Edge
- The headset paired to its 2.4 GHz dongle (the web PEQ interface is not available over
  Bluetooth or USB audio)
- On Linux, raw HID access for the dongle. A udev rule is needed, e.g.
  `/etc/udev/rules.d/70-moondrop.rules`:

  ```udev
  SUBSYSTEM=="hidraw", KERNEL=="hidraw*", ATTRS{idVendor}=="35d8", ATTRS{idProduct}=="0133", MODE="0660", TAG+="uaccess"
  SUBSYSTEM=="usb",    ATTRS{idVendor}=="35d8", ATTRS{idProduct}=="0133", MODE="0660", TAG+="uaccess"
  ```

  The filename must sort before `73-seat-late.rules` so the `uaccess` tag is processed.
  Reload rules and reconnect the dongle afterward.

## Install

### Load unpacked from a Chromium browser

1. Open the extensions page (`chrome://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this directory.

### Load via Chromium launch flag

Add this directory to a `--load-extension=` flag in the browser's flags file or launcher
configuration, alongside any existing extensions. For example, in a Chromium flags file
such as `~/.config/chromium-flags.conf` (the exact location depends on your browser):

```text
--load-extension=/path/to/existing/extensions,/path/to/moondrop-webhid-fix
```

Restart the browser completely after changing flags, then open
`https://hub.moondroplab.com/` and connect to **MOONDROP GM01 Pro**.

## Usage

1. Plug in the 2.4 GHz dongle and power on the headset so it is linked to the dongle.
2. Open `https://hub.moondroplab.com/` in the browser.
3. Click **Start connecting** and choose **MOONDROP GM01 Pro**.
4. The configuration page should connect and show battery/EQ/PEQ controls.

## Troubleshooting

- If the picker shows no device on Linux: verify the udev permissions on `/dev/hidraw*` and
  reconnect the dongle.
- If the extension is not running after a restart: check that the path in
  `--load-extension=` is correct and that the browser was fully restarted (not just a new
  window).
- Firefox and Safari cannot be used: they do not support WebHID, so the site shows
  "Your browser does not support the WebHID API". Use a Chromium-based browser.

## Uninstall

- Remove the extension from the browser's extensions page, or remove this directory from
  the `--load-extension=` flag and restart the browser.
- Optionally remove `/etc/udev/rules.d/70-moondrop.rules` and reload/trigger udev:
  ```bash
  sudo rm /etc/udev/rules.d/70-moondrop.rules
  sudo udevadm control --reload-rules
  sudo udevadm trigger --subsystem-match=hidraw --subsystem-match=usb
  ```

## Authorship

Created with an AI coding agent (DeepSeek V4.1 Flash 1214; deepseek/deepseek-flash).

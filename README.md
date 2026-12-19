# Moondrop GM01 Pro WebHID compatibility fix

A small Chromium extension that fixes the Moondrop GM01 Pro's web configuration page
(`https://hub.moondroplab.com/` / `https://hub.moondroplab.tech/`) on Linux.

## What it fixes

The Moondrop GM01 Pro 2.4 GHz dongle (`35d8:0133`) exposes its HID control interface as
**unnumbered** HID reports: the 64-byte report begins with the protocol/report byte `0x4B`,
but the HID report descriptor declares no numbered reports.

The Moondrop web app expects a numbered HID report with report ID `0x4B`, so it calls
`HIDDevice.sendReport(0x4B, ...)`. WebHID rejects a nonzero report ID on an unnumbered HID
interface, and incoming responses arrive with `reportId === 0` and the `0x4B` byte still
included, so the app reports that the headphones are not responding even though the dongle
is connected and answers raw HID queries.

The extension:

1. Patches `navigator.hid.requestDevice()` / `getDevices()` to select the dongle's control
   interface (`usagePage 0xff02`, `usage 0x0002`) instead of the adjacent consumer/media-key
   HID interface, which has the same vendor/product ID and name.
2. Translates `sendReport(0x4B, payload)` into an unnumbered 64-byte report with `0x4B` as
   the first byte.
3. Translates incoming unnumbered 64-byte reports back to report ID `0x4B` with the header
   byte stripped, matching the app's expected framing.

Only pages on the Moondrop Hub domains are affected, and only devices with USB ID
`35d8:0133`.

## Requirements

- A Chromium-based browser with WebHID support (Brave, Chrome, Chromium, Edge)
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

- If the picker shows no device: verify the udev permissions on `/dev/hidraw*` and
  reconnect the dongle.
- If the extension is not running after a restart: check that the path in
  `--load-extension=` is correct and that the browser was fully restarted (not just a new
  window).
- The site requires WebHID; Firefox and Safari are not supported.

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

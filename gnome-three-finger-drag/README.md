# GNOME Three Finger Drag

macOS-style three-finger dragging for GNOME (and other Wayland desktops) by
turning on **libinput's built-in** three-finger drag — plus a finger-count
swap so GNOME's own touchpad gestures move to four fingers.

| Fingers | What it does |
| --- | --- |
| **3** | **Drag** — rest three fingers on the touchpad and move; the thing under the cursor is dragged. Lift to drop. |
| **4** | **GNOME's original 3-finger gestures** — swipe up/down for the Overview, left/right for workspaces. |

Three fingers are drag-only: libinput's fast three-finger flick (≥ 1.31) is
reported as four fingers so GNOME's `SwipeTracker` ignores it, and no
accidental Overview appears during a quick drag. Pinch and hold gestures keep
their real finger count.

Set `ENABLE_3FG_DRAG_FAST_SWIPE=1` in the compositor's environment if you
prefer to keep that fast three-finger flick as a GNOME gesture too.

This directory no longer ships a custom uinput helper or a GNOME Shell
extension that blocks three-finger gestures. Drag is synthesised inside
libinput; the compositor just receives ordinary pointer button and motion
events. The gesture swap is done by the same shim, at the libinput API
boundary.

## Upstream shim

The drag implementation is **[enable-3fg-drag](https://github.com/joaodriessen/enable-3fg-drag)**
by Joao Driessen (MIT).

`enable-3fg-drag.c`, `Makefile`, and `LICENSE` in this directory are that
project's shim, vendored here so this aggregation repo can install it for
GNOME users. The upstream shim enables `ENABLED_3FG` on device add; this fork
additionally interposes `libinput_event_gesture_get_finger_count()` to swap
the finger count reported for swipe events. Install / uninstall wrappers
below also remove leftovers from this project's older helper-based design.

If your desktop ever gains a native toggle for libinput 3fg-drag, uninstall
this shim and use the real setting instead.

## Requirements

- **libinput ≥ 1.28** (≥ **1.31** recommended, for fast-swipe).
  Check with `libinput --version`. The gesture swap itself works on older
  libinput too, but without the drag half of the feature there is little
  point in installing it.
- A **Wayland** session.
- A touchpad libinput recognises as supporting 3-finger drag.
- `gcc`/`clang`, `make`, and libinput development headers
  (Fedora: `libinput-devel`; Debian/Ubuntu: `libinput-dev`).

## Newer libinput without replacing the system package

Native 3fg-drag needs libinput ≥ 1.28, but some distro releases still ship
1.25 (Ubuntu 24.04 / Zorin 18, for example). You do **not** have to replace
the system library: libinput 1.28 through 1.33 all keep the same
`libinput.so.10` SONAME as 1.25, so a user-local build plus two session
variables is enough — Mutter and GNOME Shell need no rebuild.

```sh
cd /tmp
curl -LO https://gitlab.freedesktop.org/libinput/libinput/-/archive/1.33.0/libinput-1.33.0.tar.gz
tar -xzf libinput-1.33.0.tar.gz
meson setup libinput-1.33-build libinput-1.33.0 \
  --prefix="$HOME/.local/opt/libinput-1.33" \
  -Ddebug-gui=false -Dtests=false -Ddocumentation=false
meson compile -C libinput-1.33-build
meson install -C libinput-1.33-build --no-rebuild
```

Then create `~/.config/environment.d/50-libinput-133.conf` (absolute paths —
`environment.d` does not expand `$HOME`):

```
LD_LIBRARY_PATH=/home/<user>/.local/opt/libinput-1.33/lib/x86_64-linux-gnu
LIBINPUT_QUIRKS_DIR=/home/<user>/.local/opt/libinput-1.33/share/libinput
```

`systemd --user` passes these to `gnome-session` and therefore to GNOME
Shell; `LIBINPUT_QUIRKS_DIR` makes the locally built library find its 57
`.quirks` files. The shim is still loaded globally through
`/etc/ld.so.preload`, so no `LD_PRELOAD` is needed here. Log out and back in,
then confirm the resolution order:

```sh
grep libinput.so.10 /proc/$(pgrep -x gnome-shell)/maps  # should show the home path
journalctl --user -b | grep enable-3fg-drag
```

Before picking a different version, check that it still exports every
`libinput_*` symbol your system's consumers need (compare `nm -D` output of
the new build against `LIBINPUT_EVENT_*` users such as `libmutter-*`).
Rollback is just removing the `environment.d` file and logging back in.

## Install

```sh
git clone https://github.com/theonegis/gnome-extensions.git
cd gnome-extensions/gnome-three-finger-drag
./install.sh
```

The script needs sudo: it installs `/usr/lib/libenable-3fg-drag.so` and, on
GNOME, adds it to `/etc/ld.so.preload`. On KDE Plasma it prefers a scoped
systemd drop-in for `plasma-kwin_wayland` instead. Override with
`./install.sh --method global` or `--method kwin`.

Then **log out and back in**. There is no Extensions app toggle anymore.

Verify:

```sh
journalctl --user -b | grep enable-3fg-drag
# -> [enable-3fg-drag] enabled 3-finger drag on "<your touchpad>": Success
# -> [enable-3fg-drag] 4-finger swipes -> GNOME's 3-finger gestures; ...
```

## Uninstall

```sh
./uninstall.sh
```

Then log out and back in. This also removes the old helper binary, user
service, udev rule, and `three-finger-drag@example.local` extension if they
were still installed.

## How it works

libinput has shipped real three-finger dragging since v1.28
(`libinput_device_config_3fg_drag_set_enabled()`). The feature is disabled by
default and can only be enabled by the process that owns the libinput
context — the compositor. Mainstream desktops do not call that API yet.

The shim interposes two libinput API calls on the compositor's input thread:

1. `libinput_get_event()` — when a newly added device supports ≥ 3-finger
   drag, enable it with `ENABLED_3FG` (deliberately **not** `ENABLED_4FG`).
   Every event is returned untouched; only one config property is set as a
   side effect.
2. `libinput_event_gesture_get_finger_count()` — Mutter calls this on every
   gesture event (`src/backends/native/meta-seat-impl.c`) and puts the result
   into the `ClutterEvent` that GNOME Shell reads. GNOME Shell's
   `SwipeTracker` hardcodes `GESTURE_FINGER_COUNT = 3` and ignores anything
   else, so reporting **3 for a real 4-finger swipe** makes GNOME run its
   original 3-finger gesture. Reporting **4 for a real 3-finger swipe**
   (libinput's fast flick) keeps it out of the way of dragging.

Only swipe events are redirected; pinch and hold are untouched. libinput's
internal state, the events themselves, and the event sequence are never
modified or dropped — only the number Mutter reads is changed.

## Why not a GNOME Shell extension?

Native 3fg-drag is configured inside the compositor's libinput context. A
Shell extension cannot flip that switch without reaching into the same
process (this shim uses `LD_PRELOAD`). Blocking Stage `TOUCHPAD_SWIPE` events
is also the wrong tool once libinput itself turns three-finger motion into
pointer drag; the finger-count swap is a single API boundary that both halves
of the behaviour can share.

## License

- Shim (`enable-3fg-drag.c`, upstream `Makefile` content):
  [MIT](LICENSE) © Joao Driessen — see
  [enable-3fg-drag](https://github.com/joaodriessen/enable-3fg-drag).
  Four-finger gesture swap added on top of the vendored shim.
- Install/uninstall wrappers in this directory: same MIT terms as the
  upstream project they adapt.

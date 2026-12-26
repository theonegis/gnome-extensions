/*
 * enable-3fg-drag — turn on libinput's native three-finger dragging in
 * Wayland compositors that don't expose the option themselves, and move
 * GNOME's stock three-finger gestures onto four fingers.
 *
 * WHAT
 * ----
 * libinput has shipped real, macOS-style three-finger dragging since v1.28
 * (Feb 2025): three fingers down = left button held, motion = drag, and
 * (since v1.31) a *fast* three-finger move is still a swipe. The drag is
 * synthesised inside libinput, so the compositor just receives ordinary
 * pointer button + motion events — nothing else has to understand it.
 *
 * Enabling that feature eats the three-finger gestures GNOME Shell uses for
 * the Overview and workspace switching: GNOME Shell's SwipeTracker only ever
 * reacts to a finger count of 3 (`GESTURE_FINGER_COUNT = 3` in
 * js/ui/swipeTracker.js) and ignores everything else.
 *
 * So this shim also swaps the finger count reported for swipe gestures:
 *
 *   real 4-finger swipe  -> reported as 3  -> GNOME's original 3-finger
 *                                             gestures (Overview / workspaces)
 *   real 3-finger swipe  -> reported as 4  -> ignored by GNOME, so three
 *                                             fingers are drag-only
 *
 * The result: three fingers drag, four fingers do what three fingers used to
 * do. Pinch and hold gestures are deliberately left alone.
 *
 * Set ENABLE_3FG_DRAG_FAST_SWIPE=1 to keep libinput's >= 1.31 fast 3-finger
 * flick as a GNOME gesture as well (i.e. only do the 4 -> 3 half of the swap).
 *
 * WHY A SHIM
 * ----------
 * The feature is DISABLED by default and can only be turned on by the
 * process that owns the libinput context (the compositor), via
 *   libinput_device_config_3fg_drag_set_enabled().
 * As of early 2026 no mainstream desktop calls it: KWin (Plasma 6.7) does
 * not (KWin issue #59), and GNOME has only an open feature request. There
 * is no config file, environment variable, or quirk to flip it. So the
 * only way in on a stock desktop is to reach into the compositor's own
 * libinput context.
 *
 * HOW
 * ---
 * This LD_PRELOAD shim interposes two libinput API calls:
 *
 *  - libinput_get_event(): whenever the compositor's libinput announces a
 *    newly added device that supports >= 3-finger drag, enable it
 *    (ENABLED_3FG, *not* ENABLED_4FG). Every event — including the
 *    DEVICE_ADDED one — is returned untouched; we only set one config
 *    property as a side effect. Non-touchpad devices report a finger count
 *    of 0 and are left alone.
 *
 *  - libinput_event_gesture_get_finger_count(): Mutter calls this on every
 *    gesture event (src/backends/native/meta-seat-impl.c) and feeds the
 *    result into the ClutterEvent that GNOME Shell's SwipeTracker inspects.
 *    Changing the returned value here is enough to redirect the gesture —
 *    libinput's own internal state is untouched and the event itself is
 *    never modified or dropped.
 *
 * NO HARD DEPENDENCY
 * ------------------
 * Every libinput function is resolved lazily through RTLD_NEXT, so this
 * object links against nothing but libc/libdl. In any process that is not
 * a libinput consumer, neither hook is ever called and the shim does
 * literally nothing — which makes even a system-wide
 * /etc/ld.so.preload install cheap and safe.
 */

#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <libinput.h> /* types + enums only; no functions are linked */

/*
 * Values of libinput's enum libinput_config_3fg_drag_state (@since 1.27).
 * Defined locally rather than taken from the header so the shim also builds
 * against older libinput-dev packages. Runtime symbol resolution is lazy:
 * on such a system set_enabled simply resolves to NULL and the 3fg-drag
 * half of the shim is skipped, while the gesture remap still works.
 */
#define DRAG_STATE_DISABLED   0	/* LIBINPUT_CONFIG_3FG_DRAG_DISABLED */
#define DRAG_STATE_ENABLED_3FG 1	/* LIBINPUT_CONFIG_3FG_DRAG_ENABLED_3FG */
#define DRAG_STATE_ENABLED_4FG 2	/* LIBINPUT_CONFIG_3FG_DRAG_ENABLED_4FG */

static struct libinput_event *(*real_get_event)(struct libinput *);
static enum libinput_event_type (*real_get_type)(struct libinput_event *);
static struct libinput_device *(*real_get_device)(struct libinput_event *);
static int (*real_get_finger_count)(struct libinput_device *);
static enum libinput_config_status (*real_set_enabled)(
	struct libinput_device *, int);
static const char *(*real_dev_name)(struct libinput_device *);
static const char *(*real_status_str)(enum libinput_config_status);
static int (*real_gesture_get_finger_count)(struct libinput_event_gesture *);
static struct libinput_event *(*real_gesture_get_base_event)(
	struct libinput_event_gesture *);

/*
 * Resolve on first use, not in a constructor: with /etc/ld.so.preload this
 * object is loaded *before* libinput itself. Both hooks run on the
 * compositor's input thread, so the plain lazy guard is sufficient here (and
 * matches the upstream shim's approach).
 */
static void resolve_symbols(void)
{
	static int resolved;

	if (resolved)
		return;
	resolved = 1;

	real_get_event = dlsym(RTLD_NEXT, "libinput_get_event");
	real_get_type = dlsym(RTLD_NEXT, "libinput_event_get_type");
	real_get_device = dlsym(RTLD_NEXT, "libinput_event_get_device");
	real_get_finger_count = dlsym(
		RTLD_NEXT, "libinput_device_config_3fg_drag_get_finger_count");
	real_set_enabled = dlsym(
		RTLD_NEXT, "libinput_device_config_3fg_drag_set_enabled");
	real_dev_name = dlsym(RTLD_NEXT, "libinput_device_get_name");
	real_status_str = dlsym(RTLD_NEXT, "libinput_config_status_to_str");
	real_gesture_get_finger_count = dlsym(
		RTLD_NEXT, "libinput_event_gesture_get_finger_count");
	real_gesture_get_base_event = dlsym(
		RTLD_NEXT, "libinput_event_gesture_get_base_event");
}

static int keep_3fg_fast_swipe(void)
{
	static int value = -1;
	const char *env;

	if (value < 0) {
		env = getenv("ENABLE_3FG_DRAG_FAST_SWIPE");
		value = env && *env && *env != '0';
	}
	return value;
}

static int is_swipe_event(struct libinput_event_gesture *event)
{
	struct libinput_event *base;
	enum libinput_event_type type;

	if (!real_gesture_get_base_event || !real_get_type)
		return 0;

	base = real_gesture_get_base_event(event);
	if (!base)
		return 0;

	type = real_get_type(base);
	return type == LIBINPUT_EVENT_GESTURE_SWIPE_BEGIN ||
	       type == LIBINPUT_EVENT_GESTURE_SWIPE_UPDATE ||
	       type == LIBINPUT_EVENT_GESTURE_SWIPE_END;
}

struct libinput_event *libinput_get_event(struct libinput *li)
{
	resolve_symbols();

	if (!real_get_event)
		return NULL; /* not a libinput consumer, or libinput missing */

	struct libinput_event *ev = real_get_event(li);
	if (ev && real_get_type && real_get_device && real_get_finger_count &&
	    real_set_enabled &&
	    real_get_type(ev) == LIBINPUT_EVENT_DEVICE_ADDED) {
		struct libinput_device *dev = real_get_device(ev);
		if (real_get_finger_count(dev) >= 3) {
			enum libinput_config_status st = real_set_enabled(
				dev, DRAG_STATE_ENABLED_3FG);
			fprintf(stderr,
				"[enable-3fg-drag] enabled 3-finger drag on \"%s\": %s\n",
				real_dev_name ? real_dev_name(dev) : "?",
				real_status_str ? real_status_str(st) : "");
			fprintf(stderr,
				"[enable-3fg-drag] 4-finger swipes -> GNOME's 3-finger gestures; "
				"3-finger swipes -> %s\n",
				keep_3fg_fast_swipe()
					? "also GNOME gestures (fast flick kept)"
					: "ignored (drag only)");
		}
	}
	return ev;
}

int libinput_event_gesture_get_finger_count(struct libinput_event_gesture *event)
{
	static int remap_logged;
	int real_count, count;

	resolve_symbols();

	if (!real_gesture_get_finger_count)
		return 0;

	real_count = real_gesture_get_finger_count(event);

	/* Only swipe events are redirected; pinch/hold keep their real count. */
	if (!is_swipe_event(event))
		return real_count;

	count = real_count;
	if (real_count == 4) {
		/* Four fingers now drive the stock GNOME three-finger gestures. */
		count = 3;
	} else if (real_count == 3 && !keep_3fg_fast_swipe()) {
		/*
		 * libinput >= 1.31 keeps a *fast* three-finger flick as a
		 * swipe. Report it as 4 fingers so GNOME's SwipeTracker skips
		 * it and three fingers stay exclusively a drag gesture.
		 */
		count = 4;
	}

	if (count != real_count && !remap_logged) {
		remap_logged = 1;
		fprintf(stderr,
			"[enable-3fg-drag] swipe finger count remapped "
			"(4 -> 3 gestures, 3 -> %s)\n",
			keep_3fg_fast_swipe() ? "unchanged" : "drag only");
	}

	return count;
}

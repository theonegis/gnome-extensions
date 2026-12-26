# SPDX-License-Identifier: GPL-3.0-or-later
import signal
import sys

import cairo
import gi
from gi.repository import GLib

GLib.set_prgname('uwb-sample')
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk, Gdk

window = Gtk.Window(title='UWBProbe')
window.set_decorated('--native' in sys.argv)
window.set_default_size(800, 480)
if '--login' in sys.argv:
    window.set_default_size(279, 320)
    window.set_resizable(False)
area = Gtk.DrawingArea()
area.add_events(Gdk.EventMask.BUTTON_PRESS_MASK)
light = True


def draw(widget, cr):
    # Exercise non-default spacing and padding that changes on maximize.
    right = widget.get_allocated_width() - (3 if window.is_maximized() else 13)
    cr.set_source_rgb(*([0.94 if light else 0.12] * 3))
    cr.paint()
    cr.set_source_rgb(*([0.12 if light else 0.94] * 3))
    if '--unknown' in sys.argv:
        cr.rectangle(right - 26, 14, 12, 12)
        cr.fill()
        return
    if '--corner' in sys.argv:
        cr.translate(12, 0)
    if '--wide' in sys.argv:
        cr.translate(-211, 24)
    cr.set_line_width(1.5)
    if '--login' in sys.argv:
        cr.translate(11, 0)
        cr.arc(right - 64, 20, 7, 0, 6.283)
        cr.stroke()
    else:
        cr.move_to(right - 105, 20)
        cr.line_to(right - 95, 20)
        cr.rectangle(right - 65, 15, 10, 10)
    cr.move_to(right - 25, 15)
    cr.line_to(right - 15, 25)
    cr.move_to(right - 15, 15)
    cr.line_to(right - 25, 25)
    cr.stroke()


def recolor():
    global light
    light = not light
    area.queue_draw()
    return True


GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGUSR1, recolor)
if '--layered' not in sys.argv:
    area.connect('draw', draw)
area.connect('button-press-event', lambda a, e: print('UWB native click', flush=True))
window.connect('destroy', Gtk.main_quit)
window.add(area)
window.show_all()

if '--layered' in sys.argv:
    # Only this Wayland subsurface carries glyphs. The main surface is blank.
    attributes = Gdk.WindowAttr()
    attributes.window_type = Gdk.WindowType.SUBSURFACE
    attributes.wclass = Gdk.WindowWindowClass.INPUT_OUTPUT
    attributes.width, attributes.height = 240, 40
    attributes.x, attributes.y = 560, 0
    header = Gdk.Window.new(None, attributes,
                            Gdk.WindowAttributesType.X | Gdk.WindowAttributesType.Y)
    header.set_transient_for(window.get_window())
    header.show()

    def paint_header():
        region = cairo.Region(cairo.RectangleInt(0, 0, 240, 40))
        context = header.begin_draw_frame(region)
        cr = context.get_cairo_context()
        cr.translate(-560, 0)
        draw(area, cr)
        header.end_draw_frame(context)
        header.invalidate_rect(None, False)
        area.queue_draw()
        return False

    GLib.timeout_add(200, paint_header)

GLib.timeout_add_seconds(22, Gtk.main_quit)
Gtk.main()

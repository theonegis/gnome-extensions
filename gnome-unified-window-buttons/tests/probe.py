# SPDX-License-Identifier: GPL-3.0-or-later
import signal
import sys

import gi
from gi.repository import GLib

GLib.set_prgname('uwb-sample')
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk, Gdk

window = Gtk.Window(title='UWBProbe')
window.set_decorated('--native' in sys.argv)
window.set_default_size(800, 480)
area = Gtk.DrawingArea()
area.add_events(Gdk.EventMask.BUTTON_PRESS_MASK)
light = True


def draw(widget, cr):
    # Exercise non-default spacing and padding that changes on maximize.
    right = widget.get_allocated_width() - (3 if window.is_maximized() else 13)
    cr.set_source_rgb(*([0.94 if light else 0.12] * 3))
    cr.paint()
    cr.set_source_rgb(*([0.12 if light else 0.94] * 3))
    cr.set_line_width(1.5)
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
area.connect('draw', draw)
area.connect('button-press-event', lambda a, e: print('UWB native click', flush=True))
window.connect('destroy', Gtk.main_quit)
window.add(area)
window.show_all()
GLib.timeout_add_seconds(22, Gtk.main_quit)
Gtk.main()

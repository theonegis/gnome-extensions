import gi
gi.require_version('Gtk','3.0')
from gi.repository import Gtk, GLib
window = Gtk.Window(title='Clipboard test')
entry = Gtk.Entry()
window.add(entry)
entry.connect('changed',lambda e: window.set_title('Pasted' if e.get_text() == 'hello 世界' else 'Incorrect'))
window.show_all()
entry.grab_focus()
GLib.timeout_add_seconds(15, Gtk.main_quit)
Gtk.main()

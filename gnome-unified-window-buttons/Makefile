UUID := unified-window-buttons@tanzhenyu
SCHEMA := schemas/org.gnome.shell.extensions.unified-window-buttons.gschema.xml

.PHONY: pack test install test-prefs
pack: schemas/gschemas.compiled
	mkdir -p dist
	gnome-extensions pack --force --out-dir=dist --extra-source=apps.js --extra-source=appPicker.js \
		--extra-source=controls.js --extra-source=surfaces.js --extra-source=LICENSE --schema=$(SCHEMA) .

schemas/gschemas.compiled: $(SCHEMA)
	glib-compile-schemas --strict schemas

test: schemas/gschemas.compiled
	gjs -m tests/controls.js
	gjs -m tests/surfaces.js
	gjs -m tests/apps.js

test-prefs: schemas/gschemas.compiled
	GDK_BACKEND=x11 GIO_USE_VFS=local GTK_A11Y=none GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR=$(CURDIR)/schemas xvfb-run -a env DBUS_SESSION_BUS_ADDRESS=disabled: gjs -m tests/prefs.js

install: pack
	gnome-extensions install --force dist/$(UUID).shell-extension.zip

.PHONY: test-wayland
test-wayland: pack
	bash tests/wayland.sh

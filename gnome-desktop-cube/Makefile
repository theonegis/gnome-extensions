UUID = desktop-cube@tanzhenyu
DEST = $(HOME)/.local/share/gnome-shell/extensions/$(UUID)
SCHEMA = schemas/org.gnome.shell.extensions.zorin-desktop-cube.gschema.xml
FILES = extension.js metadata.json prefs.js stylesheet.css src resources LICENSE COPYRIGHT

.PHONY: build test install test-wayland

build:
	glib-compile-schemas --strict schemas

test: build
	gjs -m tests/animation.js

test-wayland: test
	bash tests/wayland.sh

install: test
	mkdir -p "$(DEST)/schemas"
	cp -r $(FILES) "$(DEST)/"
	cp $(SCHEMA) "$(DEST)/schemas/"
	glib-compile-schemas --strict "$(DEST)/schemas"

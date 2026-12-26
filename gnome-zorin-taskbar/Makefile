UUID := zorin-taskbar@tanzhenyu
BUNDLE := dist/$(UUID).shell-extension.zip
SOURCES := metadata.json stylesheet.css $(wildcard *.js img/*.svg ui/*.ui schemas/*.xml schemas/*.gschema.override) COPYING COPYRIGHT README.md

.PHONY: pack install
pack: $(BUNDLE)

$(BUNDLE): $(SOURCES) Makefile
	mkdir -p dist
	glib-compile-schemas --strict --targetdir=schemas schemas
	zip -q -FS $@ $(SOURCES) schemas/gschemas.compiled

install: pack
	gnome-extensions install --force $(BUNDLE)

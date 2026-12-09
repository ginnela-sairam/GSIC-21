# ============================================================================
#  GSIC-21 C SDK — build, libraries, pkg-config & install (C99, zero deps)
# ============================================================================
#  make           build the CLI (gsic21), self-test binary, libgsic21.a/.so, gsic21.pc
#  make test      run the self-test battery
#  make install   install headers, static/shared libs, pkg-config, and CLI
#  make clean     remove build artifacts
#
#  Author : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
#  License: Apache-2.0
# ============================================================================

CC      ?= cc
AR      ?= ar
CFLAGS  ?= -std=c99 -O2 -Wall -Wextra -Wpedantic
PREFIX  ?= /usr/local
LIBDIR  ?= $(PREFIX)/lib
INCDIR  ?= $(PREFIX)/include
BINDIR  ?= $(PREFIX)/bin
PKGDIR  ?= $(LIBDIR)/pkgconfig

.PHONY: all libs test install clean

all: gsic21 gsic21-test libs gsic21.pc

libs: libgsic21.a libgsic21.so

gsic21.o: gsic21.c gsic21.h
	$(CC) $(CFLAGS) -fPIC -c -o gsic21.o gsic21.c

libgsic21.a: gsic21.o
	$(AR) rcs libgsic21.a gsic21.o

libgsic21.so: gsic21.c gsic21.h
	$(CC) $(CFLAGS) -fPIC -shared -o libgsic21.so gsic21.c -lm

gsic21.pc: Makefile gsic21.h
	@printf "prefix=%s\nexec_prefix=\$${prefix}\nlibdir=%s\nincludedir=%s\n\nName: gsic21\nDescription: GSIC-21 C99 Deterministic Silicon SDK (Assembler + Golden Machine)\nVersion: 1.10.0\nLibs: -L\$${libdir} -lgsic21 -lm\nCflags: -I\$${includedir}\n" "$(PREFIX)" "$(LIBDIR)" "$(INCDIR)" > gsic21.pc

gsic21: cli.c gsic21.c gsic21.h
	$(CC) $(CFLAGS) -o gsic21 cli.c gsic21.c -lm

gsic21-test: test_gsic21.c gsic21.c gsic21.h
	$(CC) $(CFLAGS) -DGSIC21_NO_MAIN -o gsic21-test test_gsic21.c gsic21.c -lm

test: gsic21-test
	./gsic21-test

install: all
	install -d "$(DESTDIR)$(BINDIR)" "$(DESTDIR)$(INCDIR)" "$(DESTDIR)$(LIBDIR)" "$(DESTDIR)$(PKGDIR)"
	install -m 755 gsic21 "$(DESTDIR)$(BINDIR)/gsic21"
	install -m 644 gsic21.h "$(DESTDIR)$(INCDIR)/gsic21.h"
	install -m 644 libgsic21.a "$(DESTDIR)$(LIBDIR)/libgsic21.a"
	install -m 755 libgsic21.so "$(DESTDIR)$(LIBDIR)/libgsic21.so"
	install -m 644 gsic21.pc "$(DESTDIR)$(PKGDIR)/gsic21.pc"

clean:
	rm -f gsic21 gsic21-test gsic21-asan gsic21-cli-asan gsic21.o libgsic21.a libgsic21.so gsic21.pc

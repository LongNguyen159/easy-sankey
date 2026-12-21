# Material Symbols Outlined

This font is a modified copy of `material-symbols-outlined.woff2` from `material-symbols@0.49.0`, distributed under the included Apache 2.0 license. It uses the original default axis values and retains the complete glyph and ligature catalog.

To update it, extract the outlined WOFF2 from the desired upstream npm release and use FontTools with Brotli support.

```sh
fonttools varLib.instancer material-symbols-outlined.woff2 FILL=0 GRAD=0 wght=400 opsz=24 --no-recalc-timestamp -o outlined.woff2
```

Name the output `outlined.<first 12 lowercase hex digits of SHA-256>.woff2` and update its references in `outlined.css` and `src/index.html`. The web server caches these filenames for one year.
